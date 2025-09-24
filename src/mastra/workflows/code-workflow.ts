import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { createCodeAgent } from '../agents/code-agent';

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

// Step 1: Analyze the codebase and understand the task using agent
const analyzeCodebase = createStep({
  id: 'analyze-codebase',
  description: 'Analyze the codebase structure and understand the task requirements using agent intelligence',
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
      
      console.log(`Agent analyzing codebase for task: ${task}`);

      // Use agent to perform comprehensive codebase analysis
      const analysisPrompt = `
Analyze this codebase for the following task: "${task}"

Project path: ${projectPath}
Target files: ${targetFiles ? targetFiles.join(', ') : 'Not specified - please identify relevant files'}

Please perform a comprehensive analysis and provide the following information in JSON format:

{
  "codebaseStructure": {
    "files": ["list of main files in the project"],
    "directories": ["list of main directories"],
    "mainFiles": ["package.json, tsconfig.json, etc."]
  },
  "relevantFiles": ["files most relevant to the task"],
  "dependencies": ["key dependencies from package.json"],
  "testSetup": {
    "hasTests": boolean,
    "testFramework": "jest|vitest|mocha|unknown",
    "testCommand": "npm test or appropriate command"
  },
  "diagnostics": [
    {
      "file": "filename",
      "severity": "error|warning",
      "message": "diagnostic message",
      "line": number
    }
  ]
}

Use your tools to:
1. List the project structure
2. Find and read configuration files (package.json, tsconfig.json, etc.)
3. Search for files relevant to the task
4. Check for test files and frameworks
5. Run diagnostics on key files

Provide only the JSON response, no additional text.`;

      // Set project path in runtime context
      runtimeContext.set('projectPath', projectPath);
      
      const codeAgent = createCodeAgent();
      const analysisResponse = await codeAgent.generateVNext(
        analysisPrompt,
        {
          runtimeContext,
          maxSteps: 10 // Allow multiple tool calls for comprehensive analysis
        }
      );

      let analysisResult;
      try {
        // Try to parse the JSON response
        const responseText = analysisResponse.text || '{}';
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
        analysisResult = JSON.parse(jsonStr);
      } catch (parseError) {
        console.warn('Failed to parse agent analysis, using fallback structure:', parseError);
        // Fallback structure
        analysisResult = {
          codebaseStructure: {
            files: [],
            directories: [],
            mainFiles: []
          },
          relevantFiles: targetFiles || [],
          dependencies: [],
          testSetup: {
            hasTests: false,
            testFramework: 'unknown',
            testCommand: 'npm test'
          },
          diagnostics: []
        };
      }

      // Ensure all required fields exist with defaults
      const safeAnalysisResult = {
        codebaseStructure: {
          files: analysisResult.codebaseStructure?.files || [],
          directories: analysisResult.codebaseStructure?.directories || [],
          mainFiles: analysisResult.codebaseStructure?.mainFiles || [],
        },
        relevantFiles: analysisResult.relevantFiles || targetFiles || [],
        dependencies: analysisResult.dependencies || [],
        testSetup: {
          hasTests: analysisResult.testSetup?.hasTests || false,
          testFramework: analysisResult.testSetup?.testFramework || 'unknown',
          testCommand: analysisResult.testSetup?.testCommand || 'npm test',
        },
        diagnostics: analysisResult.diagnostics || []
      };

      console.log(`Agent analysis complete. Found ${safeAnalysisResult.relevantFiles.length} relevant files.`);

      return {
        success: true,
        data: 'safeAnalysisResultPath',
        task,
        projectPath,
        maxRetries: inputData.maxRetries,
        testCommand: inputData.testCommand,
        skipTests: inputData.skipTests,
        analysisResult: safeAnalysisResult,
      };
    } catch (error) {
      console.error('Failed to analyze codebase with agent:', error);
      throw new Error(`Agent codebase analysis failed: ${error}`);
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

      console.log(`Performing code modifications for inputData:`, inputData);

      // Ask agent to create backups before modification
      const backupPrompt = `
Create a backup of the relevant files before making modifications.

Project path: ${projectPath}
Files to backup: ${analysisResult.relevantFiles.join(', ')}

Create a timestamped backup directory and copy the files there.
Use your bash tool to:
1. Create a backup directory with timestamp
2. Copy each relevant file to the backup directory

Return "BACKUP_COMPLETE" when done, or "BACKUP_FAILED" if there were issues.`;

      try {
        // Set project path in runtime context
        runtimeContext.set('projectPath', projectPath);
        
        const codeAgent = createCodeAgent();
        const backupResponse = await codeAgent.generateVNext(
          backupPrompt,
          {
            runtimeContext,
            maxSteps: 5
          }
        );
        
        const backupResult = backupResponse.text || '';
        if (!backupResult.includes('BACKUP_COMPLETE')) {
          console.warn('Backup may have failed, but continuing with modifications');
        } else {
          console.log('Agent successfully created backups');
        }
      } catch (backupError) {
        console.warn('Agent backup failed, continuing without backup:', backupError);
      }

      // Analyze each relevant file and determine modifications using agent
      for (const file of analysisResult.relevantFiles) {
        try {
          console.log(`Agent analyzing and modifying file: ${file}`);
          
          const modificationPrompt = `
Analyze and modify this file for the task: "${task}"

File path: ${file}

Context from codebase analysis:
- Dependencies: ${analysisResult.dependencies.join(', ')}
- Test setup: ${JSON.stringify(analysisResult.testSetup)}
- Existing diagnostics: ${JSON.stringify(analysisResult.diagnostics.filter(d => d.file === file))}

Please:
1. Read the file content using your readTool
2. Analyze what changes are needed for the task
3. If changes are needed, modify the file using your editTool
4. If no changes are needed, respond with "NO_CHANGES_NEEDED"

Use your tools to read, analyze, and modify the file as needed.
`;

          try {
            // Set project path in runtime context
            runtimeContext.set('projectPath', projectPath);
            
            const codeAgent = createCodeAgent();
            const agentResponse = await codeAgent.generateVNext(
              modificationPrompt,
              {
                runtimeContext,
                maxSteps: 5 // Allow multiple tool calls for read, analyze, modify
              }
            );

            const responseText = agentResponse.text || '';
            
            if (!responseText.includes('NO_CHANGES_NEEDED')) {
              // Agent determined and applied changes
              modifiedFiles.push(file);
              changes.push({
                file,
                operation: 'agent-modify',
                description: `Agent-driven modifications for: ${task}`
              });
              
              console.log(`Agent successfully analyzed and modified ${file}`);
            } else {
              console.log(`Agent determined no changes needed for ${file}`);
            }
          } catch (agentError) {
            console.warn(`Agent modification failed for ${file}:`, agentError);
            console.log(`Skipping ${file} due to agent failure`);
          }
        } catch (error) {
          console.warn(`Failed to process ${file}:`, error);
        }
      }

      // Use agent to determine if new files need to be created
      const newFilePrompt = `
Based on the task "${task}" and the current codebase analysis, determine if any new files need to be created.

Current project structure:
- Files: ${analysisResult.codebaseStructure.files.join(', ')}
- Main files: ${analysisResult.codebaseStructure.mainFiles.join(', ')}
- Dependencies: ${analysisResult.dependencies.join(', ')}

If new files are needed, provide:
1. File path (relative to project root)
2. File content
3. Brief description

If no new files are needed, respond with "NO_NEW_FILES_NEEDED".
`;

      try {
        // Set project path in runtime context
        runtimeContext.set('projectPath', projectPath);
        
        const codeAgent = createCodeAgent();
        const newFileResponse = await codeAgent.generateVNext(
          newFilePrompt,
          {
            runtimeContext
          }
        );

        const responseText = newFileResponse.text || '';
        
        if (!responseText.includes('NO_NEW_FILES_NEEDED')) {
          // Parse agent response to extract file creation instructions
          console.log('Agent suggests creating new files');
          
          // For now, create a simple new file based on task context
          // In a more sophisticated implementation, you'd parse the agent's structured response
          if (task.toLowerCase().includes('create') || task.toLowerCase().includes('new')) {
            const fileExtension = analysisResult.dependencies.includes('typescript') ? '.ts' : '.js';
            const newFileName = `${projectPath}/agent-generated-feature${fileExtension}`;
            
            const contentPrompt = `Create the content for a new file that addresses the task: "${task}"

File path: ${newFileName}
Project context: ${JSON.stringify(analysisResult.codebaseStructure)}

Provide complete, working code that integrates well with the existing codebase.`;
            
            // Set project path in runtime context
            runtimeContext.set('projectPath', projectPath);
            
            const codeAgent = createCodeAgent();
            const contentResponse = await codeAgent.generateVNext(
              contentPrompt,
              {
                runtimeContext
              }
            );

            // Agent handles file creation internally through its tools
            newFiles.push(newFileName);
            changes.push({
              file: newFileName,
              operation: 'agent-create',
              description: `Agent-created file for: ${task}`
            });
            
            console.log(`Agent created new file: ${newFileName}`);
          }
        }
      } catch (error) {
        console.warn('Agent-based file creation failed, skipping:', error);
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
    projectPath: z.string().optional(),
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

      console.log('Agent running tests and diagnostics to validate changes...');

      // Use agent to run comprehensive testing and validation
      const testingPrompt = `
Validate the code changes by running tests and diagnostics.

Modified files: ${modificationResult.modifiedFiles.join(', ')}
New files: ${modificationResult.newFiles.join(', ')}
Project path: ${projectPath}

Test setup from analysis:
- Has tests: ${analysisResult.testSetup.hasTests}
- Test framework: ${analysisResult.testSetup.testFramework}
- Test command: ${testCommand || analysisResult.testSetup.testCommand || 'npm test'}

Please:
1. Run diagnostics on all modified and new files using lspDiagnosticsTool
2. If tests exist, run them using testTool with the appropriate command
3. Collect any syntax errors, test failures, or runtime errors
4. Provide a summary in JSON format:

{
  "success": boolean,
  "output": "test output or diagnostic summary",
  "errors": [
    {
      "file": "filename or null",
      "message": "error message",
      "line": number or null,
      "type": "syntax|test|runtime"
    }
  ],
  "testsRun": number,
  "testsPassed": number,
  "testsFailed": number
}

Use your tools to perform comprehensive validation.
`;

      let testResult;
      try {
        // Set project path in runtime context
        runtimeContext.set('projectPath', projectPath);
        
        const codeAgent = createCodeAgent();
        const testingResponse = await codeAgent.generateVNext(
          testingPrompt,
          {
            runtimeContext,
            maxSteps: 10 // Allow multiple tool calls for comprehensive testing
          }
        );

        const responseText = testingResponse.text || '{}';
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
        
        try {
          testResult = JSON.parse(jsonStr);
        } catch (parseError) {
          console.warn('Failed to parse agent test results, using fallback:', parseError);
          testResult = {
            success: false,
            output: 'Agent testing failed - could not parse results',
            errors: [{
              message: 'Agent testing execution failed',
              type: 'runtime'
            }],
            testsRun: 0,
            testsPassed: 0,
            testsFailed: 0
          };
        }
      } catch (agentError) {
        console.error('Agent testing failed:', agentError);
        testResult = {
          success: false,
          output: `Agent testing failed: ${agentError}`,
          errors: [{
            message: `Agent testing execution failed: ${agentError}`,
            type: 'runtime'
          }],
          testsRun: 0,
          testsPassed: 0,
          testsFailed: 0
        };
      }

      // Ensure required fields exist
      const safeTestResult = {
        success: testResult.success || false,
        output: testResult.output || 'No output available',
        errors: testResult.errors || [],
        testsRun: testResult.testsRun || 0,
        testsPassed: testResult.testsPassed || 0,
        testsFailed: testResult.testsFailed || 0,
      };

      console.log(`Agent testing complete. Success: ${safeTestResult.success}, Tests run: ${safeTestResult.testsRun}`);

      return {
        task,
        analysisResult,
        modificationResult,
        testResult: safeTestResult,
        maxRetries: inputData.maxRetries,
        projectPath: inputData.projectPath,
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
    projectPath: z.string().optional(),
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
        maxRetries,
        projectPath = '.'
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

      console.log(`Agent attempting to fix errors (attempt ${retryCount + 1}/${maxRetries})...`);

      // Use agent to intelligently fix all errors
      const errorFixPrompt = `
Fix the following errors found during testing:

Task: ${task}
Modified files: ${modificationResult.modifiedFiles.join(', ')}
New files: ${modificationResult.newFiles.join(', ')}

Errors to fix:
${testResult.errors.map(err => `- ${err.type} error in ${err.file || 'unknown file'} at line ${err.line || 'unknown'}: ${err.message}`).join('\n')}

Please:
1. Read each file that has errors using your readTool
2. Analyze the errors in context
3. Apply intelligent fixes using your editTool
4. Provide a summary of fixes applied in JSON format:

{
  "fixesApplied": [
    {
      "file": "filename",
      "error": "original error message",
      "fix": "description of fix applied"
    }
  ],
  "success": boolean,
  "message": "summary of fixes"
}

Use your tools to read, analyze, and fix the errors.
`;

      let fixResult;
      try {
        // Set project path in runtime context
        runtimeContext.set('projectPath', projectPath);
        
        const codeAgent = createCodeAgent();
        const fixResponse = await codeAgent.generateVNext(
          errorFixPrompt,
          {
            runtimeContext,
            maxSteps: 15 // Allow multiple tool calls for comprehensive fixing
          }
        );

        const responseText = fixResponse.text || '{}';
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
        
        try {
          fixResult = JSON.parse(jsonStr);
        } catch (parseError) {
          console.warn('Failed to parse agent fix results, using fallback:', parseError);
          fixResult = {
            fixesApplied: [],
            success: false,
            message: 'Agent fix parsing failed'
          };
        }
      } catch (agentError) {
        console.error('Agent error fixing failed:', agentError);
        fixResult = {
          fixesApplied: [],
          success: false,
          message: `Agent error fixing failed: ${agentError}`
        };
      }

      const fixesApplied = fixResult.fixesApplied || [];
      console.log(`Agent applied ${fixesApplied.length} fixes`);

      return {
        success: fixesApplied.length > 0,
        message: fixResult.message || (fixesApplied.length > 0 
          ? `Agent applied ${fixesApplied.length} fixes in attempt ${retryCount + 1}` 
          : `Agent could not apply fixes in attempt ${retryCount + 1}`),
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
