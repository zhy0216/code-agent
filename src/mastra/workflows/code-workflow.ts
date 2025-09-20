import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import * as path from 'path';
import { 
  readTool,
  editTool,
  writeTool,
  bashTool,
  grepTool,
  listTool,
  globTool,
  lspDiagnosticsTool,
  testTool,
  patchTool
} from '../tools';

// Schema for code modification task
const codeTaskSchema = z.object({
  task: z.string().describe('Description of the coding task to perform'),
  targetFiles: z.array(z.string()).optional().describe('Specific files to target (optional)'),
  projectPath: z.string().optional().describe('Project root path (defaults to current directory)'),
  maxRetries: z.number().default(3).describe('Maximum number of fix attempts'),
  testCommand: z.string().optional().describe('Custom test command to run'),
  skipTests: z.boolean().default(false).describe('Skip testing step'),
});

// Schema for analysis results
const analysisResultSchema = z.object({
  codebaseStructure: z.object({
    files: z.array(z.string()),
    directories: z.array(z.string()),
    mainFiles: z.array(z.string()),
  }),
  relevantFiles: z.array(z.string()),
  dependencies: z.array(z.string()),
  testSetup: z.object({
    hasTests: z.boolean(),
    testFramework: z.string().optional(),
    testCommand: z.string().optional(),
  }),
  diagnostics: z.array(z.object({
    file: z.string(),
    severity: z.string(),
    message: z.string(),
    line: z.number().optional(),
  })),
});

// Schema for modification results
const modificationResultSchema = z.object({
  modifiedFiles: z.array(z.string()),
  newFiles: z.array(z.string()),
  backupCreated: z.boolean(),
  changes: z.array(z.object({
    file: z.string(),
    operation: z.string(),
    description: z.string(),
  })),
});

// Schema for test results
const testResultSchema = z.object({
  success: z.boolean(),
  output: z.string(),
  errors: z.array(z.object({
    file: z.string().optional(),
    message: z.string(),
    line: z.number().optional(),
    type: z.string(), // 'syntax', 'runtime', 'test', 'lint'
  })),
  testsRun: z.number(),
  testsPassed: z.number(),
  testsFailed: z.number(),
});

// Step 1: Analyze the codebase and understand the task
const analyzeCodebase = createStep({
  id: 'analyze-codebase',
  description: 'Analyze the codebase structure and understand the task requirements',
  inputSchema: codeTaskSchema,
  outputSchema: z.object({
    task: z.string(),
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
    analysisResult: analysisResultSchema,
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }

    try {
      const { task, targetFiles, projectPath = '.' } = inputData;
      
      console.log(`Analyzing codebase for task: ${task}`);

      // 1. Get overall project structure
      const projectStructure = await listTool.execute!({
        context: { 
          path: projectPath,
          showHidden: false
        },
        runtimeContext
      }) as { files: string[], directories: string[] };

      // 2. Find main files (package.json, tsconfig.json, etc.)
      const mainFiles = await globTool.execute!({
        context: {
          pattern: 'package.json',
          path: projectPath,
          ignoreCase: false
        },
        runtimeContext
      }) as { matches: string[] };

      // 3. If target files not specified, find relevant files based on task
      let relevantFiles: string[] = [];
      if (targetFiles && targetFiles.length > 0) {
        relevantFiles = targetFiles;
      } else {
        // Search for files related to the task
        // Create a safe regex pattern from task keywords
        const taskWords = task.split(' ')
          .slice(0, 3)
          .filter(word => word.length > 2) // Filter out short words
          .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); // Escape regex special chars
        
        const searchPattern = taskWords.length > 0 ? taskWords.join('|') : 'function|class|export';
        
        const searchResult = await grepTool.execute!({
          context: {
            pattern: searchPattern,
            path: projectPath,
            include: '*.{js,ts,jsx,tsx,py,java,go,rs}',
            caseInsensitive: true
          },
          runtimeContext
        }) as { matches: number; results: string };
        
        // Extract file paths from search results
        if (searchResult.results && searchResult.results !== 'No matches found') {
          const lines = searchResult.results.split('\n');
          const filePaths = lines
            .filter(line => line.endsWith(':') && !line.startsWith('  '))
            .map(line => line.slice(0, -1))
            .map(relativePath => path.resolve(projectPath, relativePath));
          relevantFiles = [...new Set(filePaths)].slice(0, 10);
        } else {
          // Fallback to main files if no search results
          relevantFiles = mainFiles.matches.slice(0, 10);
        }
      }

      // 4. Check for dependencies
      const packageJsonExists = mainFiles.matches.includes('package.json');
      let dependencies: string[] = [];
      if (packageJsonExists) {
        const packageContent = await readTool.execute!({
          context: { filePath: `${projectPath}/package.json` },
          runtimeContext
        }) as { content: string };
        
        try {
          const packageJson = JSON.parse(packageContent.content);
          dependencies = [
            ...Object.keys(packageJson.dependencies || {}),
            ...Object.keys(packageJson.devDependencies || {})
          ];
        } catch (e) {
          console.warn('Failed to parse package.json');
        }
      }

      // 5. Detect test setup
      const testSetup = {
        hasTests: false,
        testFramework: undefined as string | undefined,
        testCommand: undefined as string | undefined,
      };

      const testFiles = await globTool.execute!({
        context: {
          pattern: '**/*.{test,spec}.*',
          path: projectPath,
          ignoreCase: false
        },
        runtimeContext
      }) as { matches: string[] };

      if (testFiles.matches.length > 0) {
        testSetup.hasTests = true;
        
        // Detect test framework
        if (dependencies.includes('jest')) {
          testSetup.testFramework = 'jest';
          testSetup.testCommand = 'npm test';
        } else if (dependencies.includes('vitest')) {
          testSetup.testFramework = 'vitest';
          testSetup.testCommand = 'npm run test';
        } else if (dependencies.includes('mocha')) {
          testSetup.testFramework = 'mocha';
          testSetup.testCommand = 'npm test';
        } else {
          testSetup.testFramework = 'unknown';
          testSetup.testCommand = 'npm test';
        }
      }

      // 6. Run diagnostics on relevant files
      const diagnostics: Array<{ file: string; severity: string; message: string; line?: number }> = [];
      for (const file of relevantFiles.slice(0, 5)) { // Limit to first 5 files to avoid timeout
        try {
          const fileDiagnostics = await lspDiagnosticsTool.execute!({
            context: { 
              filePath: file,
              includeWarnings: false
            },
            runtimeContext
          }) as { diagnostics: Array<{ severity: string; message: string; line?: number }> };
          
          fileDiagnostics.diagnostics.forEach(diag => {
            diagnostics.push({
              file,
              severity: diag.severity,
              message: diag.message,
              line: diag.line,
            });
          });
        } catch (e) {
          console.warn(`Failed to get diagnostics for ${file}:`, e);
        }
      }

      return {
        task,
        projectPath,
        maxRetries: inputData.maxRetries,
        testCommand: inputData.testCommand,
        skipTests: inputData.skipTests,
        analysisResult: {
          codebaseStructure: {
            files: projectStructure.files,
            directories: projectStructure.directories,
            mainFiles: mainFiles.matches,
          },
          relevantFiles,
          dependencies,
          testSetup,
          diagnostics,
        },
      };
    } catch (error) {
      console.error('Failed to analyze codebase:', error);
      throw new Error(`Codebase analysis failed: ${error}`);
    }
  },
});

// Step 2: Modify the code based on the task
const modifyCode = createStep({
  id: 'modify-code',
  description: 'Perform the requested code modifications',
  inputSchema: z.object({
    task: z.string(),
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
    analysisResult: analysisResultSchema,
  }),
  outputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
    modificationResult: modificationResultSchema,
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }

    try {
      const { task, analysisResult, projectPath = '.' } = inputData;
      const modifiedFiles: string[] = [];
      const newFiles: string[] = [];
      const changes: Array<{ file: string; operation: string; description: string }> = [];

      console.log(`Performing code modifications for task: ${task}`);

      // Create backup of existing files before modification
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupDir = `${projectPath}/.backup-${timestamp}`;
      
      await bashTool.execute!({
        context: { 
          command: `mkdir -p "${backupDir}"`,
          description: 'Create backup directory',
          timeout: 5000
        },
        runtimeContext
      });

      for (const file of analysisResult.relevantFiles) {
        try {
          await bashTool.execute!({
            context: { 
              command: `cp "${file}" "${backupDir}/"`,
              description: `Backup file ${file}`,
              timeout: 5000
            },
            runtimeContext
          });
        } catch (e) {
          console.warn(`Failed to backup ${file}:`, e);
        }
      }

      // Analyze each relevant file and determine modifications
      for (const file of analysisResult.relevantFiles) {
        try {
          const fileContent = await readTool.execute!({
            context: { filePath: file },
            runtimeContext
          }) as { content: string };

          // Use AI agent context to determine what changes are needed
          // This is a simplified example - in practice, you'd use more sophisticated
          // analysis based on the task description
          
          if (task.toLowerCase().includes('fix') || task.toLowerCase().includes('bug')) {
            // Bug fix scenario - look for common issues
            const lines = fileContent.content.split('\n');
            let hasChanges = false;

            // Example: Fix common syntax issues
            const fixedLines = lines.map(line => {
              if (line.includes('console.log') && !line.includes(';')) {
                hasChanges = true;
                return line + ';';
              }
              return line;
            });

            if (hasChanges) {
              await editTool.execute!({
                context: {
                  filePath: file,
                  oldString: fileContent.content,
                  newString: fixedLines.join('\n'),
                  replaceAll: false
                },
                runtimeContext
              });

              modifiedFiles.push(file);
              changes.push({
                file,
                operation: 'fix',
                description: 'Fixed syntax issues'
              });
            }
          } else if (task.toLowerCase().includes('add') || task.toLowerCase().includes('new')) {
            // Addition scenario
            if (file.endsWith('.ts') || file.endsWith('.js')) {
              // Add a new function or feature
              const newFunction = `
// Auto-generated function based on task: ${task}
export function newFeature() {
  // TODO: Implement feature based on: ${task}
  console.log('New feature implemented');
}
`;
              
              await editTool.execute!({
                context: {
                  filePath: file,
                  oldString: fileContent.content,
                  newString: fileContent.content + newFunction,
                  replaceAll: false
                },
                runtimeContext
              });

              modifiedFiles.push(file);
              changes.push({
                file,
                operation: 'add',
                description: 'Added new feature function'
              });
            }
          }
        } catch (error) {
          console.warn(`Failed to modify ${file}:`, error);
        }
      }

      // If task requires creating new files
      if (task.toLowerCase().includes('create') || task.toLowerCase().includes('new file')) {
        const newFileName = `${projectPath}/new-feature.ts`;
        const newFileContent = `// Auto-generated file for task: ${task}
export class NewFeature {
  constructor() {
    // TODO: Implement based on: ${task}
  }

  public execute() {
    console.log('Executing new feature');
  }
}
`;

        await writeTool.execute!({
          context: {
            filePath: newFileName,
            content: newFileContent
          },
          runtimeContext
        });

        newFiles.push(newFileName);
        changes.push({
          file: newFileName,
          operation: 'create',
          description: 'Created new feature file'
        });
      }

      return {
        task,
        analysisResult,
        modificationResult: {
          modifiedFiles,
          newFiles,
          backupCreated: true,
          changes,
        },
        projectPath,
        maxRetries: inputData.maxRetries,
        testCommand: inputData.testCommand,
        skipTests: inputData.skipTests,
      };
    } catch (error) {
      console.error('Failed to modify code:', error);
      throw new Error(`Code modification failed: ${error}`);
    }
  },
});

// Step 3: Test the changes
const testChanges = createStep({
  id: 'test-changes',
  description: 'Run tests and validate the code changes',
  inputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
    modificationResult: modificationResultSchema,
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
  }),
  outputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
    modificationResult: modificationResultSchema,
    testResult: testResultSchema,
    maxRetries: z.number(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }

    try {
      const { 
        task,
        modificationResult, 
        analysisResult, 
        testCommand, 
        skipTests = false,
        projectPath = '.'
      } = inputData;

      if (skipTests) {
        return {
          task,
          analysisResult,
          modificationResult,
          testResult: {
            success: true,
            output: 'Tests skipped as requested',
            errors: [],
            testsRun: 0,
            testsPassed: 0,
            testsFailed: 0,
          },
          maxRetries: inputData.maxRetries,
        };
      }

      console.log('Running tests to validate changes...');

      const errors: Array<{ file?: string; message: string; line?: number; type: string }> = [];

      // 1. Check syntax errors first
      for (const file of [...modificationResult.modifiedFiles, ...modificationResult.newFiles]) {
        try {
          const diagnostics = await lspDiagnosticsTool.execute!({
            context: { 
              filePath: file,
              includeWarnings: false
            },
            runtimeContext
          }) as { diagnostics: Array<{ severity: string; message: string; line?: number }> };

          diagnostics.diagnostics.forEach(diag => {
            if (diag.severity === 'error') {
              errors.push({
                file,
                message: diag.message,
                line: diag.line,
                type: 'syntax'
              });
            }
          });
        } catch (e) {
          console.warn(`Failed to check syntax for ${file}:`, e);
        }
      }

      // 2. Run tests if available
      let testOutput = '';
      let testsRun = 0;
      let testsPassed = 0;
      let testsFailed = 0;

      if (analysisResult.testSetup.hasTests) {
        const commandToRun = testCommand || analysisResult.testSetup.testCommand || 'npm test';
        
        try {
          const testResult = await testTool.execute!({
            context: {
              framework: analysisResult.testSetup.testFramework || 'npm',
              command: commandToRun,
              projectPath
            },
            runtimeContext
          }) as { 
            success: boolean; 
            output: string; 
            testsRun: number; 
            testsPassed: number; 
            testsFailed: number;
            errors?: Array<{ message: string; file?: string; line?: number }>;
          };

          testOutput = testResult.output;
          testsRun = testResult.testsRun;
          testsPassed = testResult.testsPassed;
          testsFailed = testResult.testsFailed;

          if (testResult.errors) {
            testResult.errors.forEach(error => {
              errors.push({
                file: error.file,
                message: error.message,
                line: error.line,
                type: 'test'
              });
            });
          }
        } catch (error) {
          console.error('Test execution failed:', error);
          errors.push({
            message: `Test execution failed: ${error}`,
            type: 'runtime'
          });
        }
      }

      const success = errors.filter(e => e.type === 'syntax' || e.type === 'test').length === 0;

      return {
        task,
        analysisResult,
        modificationResult,
        testResult: {
          success,
          output: testOutput,
          errors,
          testsRun,
          testsPassed,
          testsFailed,
        },
        maxRetries: inputData.maxRetries,
      };
    } catch (error) {
      console.error('Failed to test changes:', error);
      throw new Error(`Testing failed: ${error}`);
    }
  },
});

// Step 4: Fix errors if any
const fixErrors = createStep({
  id: 'fix-errors',
  description: 'Attempt to fix any errors found during testing',
  inputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
    modificationResult: modificationResultSchema,
    testResult: testResultSchema,
    maxRetries: z.number(),
    retryCount: z.number().default(0),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
    modifiedFiles: z.array(z.string()),
    newFiles: z.array(z.string()),
    testResults: z.object({
      testsRun: z.number(),
      testsPassed: z.number(),
      testsFailed: z.number(),
    }),
    retryCount: z.number(),
    fixesApplied: z.array(z.object({
      file: z.string(),
      error: z.string(),
      fix: z.string(),
    })),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }

    try {
      const { 
        task,
        testResult, 
        modificationResult, 
        analysisResult,
        retryCount = 0,
        maxRetries
      } = inputData;

      if (testResult.success || retryCount >= maxRetries) {
        return {
          success: testResult.success,
          message: testResult.success 
            ? 'Code task completed successfully'
            : `Code task completed with ${testResult.errors.length} remaining errors after ${retryCount} attempts`,
          modifiedFiles: modificationResult.modifiedFiles,
          newFiles: modificationResult.newFiles,
          testResults: {
            testsRun: testResult.testsRun,
            testsPassed: testResult.testsPassed,
            testsFailed: testResult.testsFailed,
          },
          retryCount,
          fixesApplied: [],
        };
      }

      console.log(`Attempting to fix errors (attempt ${retryCount + 1}/${maxRetries})...`);

      const fixesApplied: Array<{ file: string; error: string; fix: string }> = [];

      // Group errors by file
      const errorsByFile = testResult.errors.reduce((acc, error) => {
        const file = error.file || 'unknown';
        if (!acc[file]) acc[file] = [];
        acc[file].push(error);
        return acc;
      }, {} as Record<string, typeof testResult.errors>);

      // Attempt to fix errors in each file
      for (const [file, fileErrors] of Object.entries(errorsByFile)) {
        if (file === 'unknown') continue;

        try {
          const fileContent = await readTool.execute!({
            context: { filePath: file },
            runtimeContext
          }) as { content: string };

          let modifiedContent = fileContent.content;
          let hasChanges = false;

          for (const error of fileErrors) {
            // Apply simple fixes based on error type
            if (error.type === 'syntax') {
              // Fix common syntax errors
              if (error.message.includes('Missing semicolon')) {
                // Add missing semicolons
                const lines = modifiedContent.split('\n');
                if (error.line && error.line <= lines.length) {
                  const lineIndex = error.line - 1;
                  if (!lines[lineIndex].trim().endsWith(';') && 
                      !lines[lineIndex].trim().endsWith('{') &&
                      !lines[lineIndex].trim().endsWith('}')) {
                    lines[lineIndex] += ';';
                    hasChanges = true;
                    fixesApplied.push({
                      file,
                      error: error.message,
                      fix: 'Added missing semicolon'
                    });
                  }
                }
                modifiedContent = lines.join('\n');
              } else if (error.message.includes('Unexpected token')) {
                // Try to fix unexpected token errors
                const lines = modifiedContent.split('\n');
                if (error.line && error.line <= lines.length) {
                  const lineIndex = error.line - 1;
                  const line = lines[lineIndex];
                  
                  // Remove duplicate semicolons
                  if (line.includes(';;')) {
                    lines[lineIndex] = line.replace(/;;+/g, ';');
                    hasChanges = true;
                    fixesApplied.push({
                      file,
                      error: error.message,
                      fix: 'Removed duplicate semicolons'
                    });
                  }
                }
                modifiedContent = lines.join('\n');
              }
            } else if (error.type === 'test') {
              // Fix common test issues
              if (error.message.includes('is not defined')) {
                // Add missing imports or declarations
                const missingVar = error.message.match(/'(\w+)' is not defined/)?.[1];
                if (missingVar) {
                  // Add a simple declaration at the top
                  modifiedContent = `// Auto-fix: declare missing variable\nconst ${missingVar} = {};\n\n${modifiedContent}`;
                  hasChanges = true;
                  fixesApplied.push({
                    file,
                    error: error.message,
                    fix: `Added declaration for ${missingVar}`
                  });
                }
              }
            }
          }

          // Apply the fixes
          if (hasChanges) {
            await editTool.execute!({
              context: {
                filePath: file,
                oldString: fileContent.content,
                newString: modifiedContent,
                replaceAll: false
              },
              runtimeContext
            });
          }
        } catch (error) {
          console.warn(`Failed to fix errors in ${file}:`, error);
        }
      }

      return {
        success: fixesApplied.length > 0,
        message: fixesApplied.length > 0 
          ? `Applied ${fixesApplied.length} fixes in attempt ${retryCount + 1}` 
          : `No fixes could be applied in attempt ${retryCount + 1}`,
        modifiedFiles: modificationResult.modifiedFiles,
        newFiles: modificationResult.newFiles,
        testResults: {
          testsRun: testResult.testsRun,
          testsPassed: testResult.testsPassed,
          testsFailed: testResult.testsFailed,
        },
        retryCount: retryCount + 1,
        fixesApplied,
      };
    } catch (error) {
      console.error('Failed to fix errors:', error);
      throw new Error(`Error fixing failed: ${error}`);
    }
  },
});

// Main workflow with conditional retry logic
const codeWorkflow = createWorkflow({
  id: 'code-agent-workflow',
  inputSchema: codeTaskSchema,
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
    modifiedFiles: z.array(z.string()),
    newFiles: z.array(z.string()),
    testResults: z.object({
      testsRun: z.number(),
      testsPassed: z.number(),
      testsFailed: z.number(),
    }),
    retryCount: z.number(),
    fixesApplied: z.array(z.object({
      file: z.string(),
      error: z.string(),
      fix: z.string(),
    })),
  }),
})
  .map(async ({ inputData }) => inputData)
  .then(analyzeCodebase)
  .then(modifyCode)
  .then(testChanges)
  .map(async ({ inputData }) => ({
    ...inputData,
    retryCount: 0,
  }))
  .then(fixErrors);

codeWorkflow.commit();

export { codeWorkflow };
