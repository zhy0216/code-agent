import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs/promises';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export const testTool = createTool({
  id: 'test-runner',
  description: `Runs tests for a project or specific test files using various test frameworks.

Supports multiple test frameworks automatically:
- Jest (npm test, yarn test)
- Vitest (npx vitest)
- Bun test (bun test)
- Node.js native test runner (node --test)
- Mocha (npx mocha)
- Custom test scripts from package.json

Features:
- Auto-detects test framework from project configuration
- Runs all tests or specific test files/patterns
- Provides detailed test results and coverage information
- Supports watch mode for continuous testing
- Handles test timeouts and error reporting`,

  inputSchema: z.object({
    testPath: z.string().optional().describe('Specific test file or pattern to run (optional - runs all tests if not specified)'),
    framework: z.enum(['auto', 'jest', 'vitest', 'bun', 'mocha', 'node', 'custom']).optional().default('auto').describe('Test framework to use'),
    watchMode: z.boolean().optional().default(false).describe('Run tests in watch mode for continuous testing'),
    coverage: z.boolean().optional().default(false).describe('Generate test coverage report'),
    verbose: z.boolean().optional().default(false).describe('Show verbose test output'),
    timeout: z.number().optional().default(60000).describe('Test timeout in milliseconds'),
  }),

  execute: async (params: any) => {
    // Extract from context if available, otherwise use direct params
    const context = params.context || params;
    const { testPath, framework, watchMode, coverage, verbose, timeout } = context;

    let detectedFramework = framework;
    let testCommand = '';
    const cwd = process.cwd();

    try {
      // Auto-detect test framework if not specified
      if (framework === 'auto') {
        const packageJsonPath = path.join(cwd, 'package.json');
        
        try {
          const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf-8'));
          
          // Check dependencies and devDependencies
          const allDeps = {
            ...packageJson.dependencies,
            ...packageJson.devDependencies
          };
          
          if (allDeps.vitest) {
            detectedFramework = 'vitest';
          } else if (allDeps.jest || allDeps['@types/jest']) {
            detectedFramework = 'jest';
          } else if (allDeps.mocha) {
            detectedFramework = 'mocha';
          } else {
            // Check if using Bun
            try {
              await execAsync('which bun');
              detectedFramework = 'bun';
            } catch {
              detectedFramework = 'node';
            }
          }
          
          // Check for custom test script
          if (packageJson.scripts && packageJson.scripts.test) {
            const testScript = packageJson.scripts.test;
            if (testScript !== 'echo "Error: no test specified" && exit 1') {
              detectedFramework = 'custom';
              testCommand = testScript;
            }
          }
        } catch {
          // If package.json doesn't exist or can't be read, default to node
          detectedFramework = 'node';
        }
      }

      // Build test command based on framework
      if (!testCommand) {
        const testPathArg = testPath ? ` "${testPath}"` : '';
        const watchArg = watchMode ? ' --watch' : '';
        const coverageArg = coverage ? ' --coverage' : '';
        const verboseArg = verbose ? ' --verbose' : '';

        switch (detectedFramework) {
          case 'jest':
            testCommand = `npx jest${testPathArg}${watchArg}${coverageArg}${verboseArg}`;
            break;
          case 'vitest':
            testCommand = `npx vitest${testPathArg}${watchMode ? ' --watch' : ' run'}${coverageArg}`;
            break;
          case 'bun':
            testCommand = `bun test${testPathArg}${watchArg}${coverageArg}`;
            break;
          case 'mocha':
            testCommand = `npx mocha${testPathArg}${watchArg}`;
            break;
          case 'node':
            if (testPath) {
              testCommand = `node --test "${testPath}"`;
            } else {
              // Look for test files
              const testPatterns = ['**/*.test.js', '**/*.test.mjs', 'test/**/*.js', 'test/**/*.mjs'];
              testCommand = `node --test ${testPatterns.join(' ')}`;
            }
            break;
          case 'custom':
            // testCommand already set from package.json
            break;
          default:
            throw new Error(`Unsupported test framework: ${detectedFramework}`);
        }
      }

      // Look for test files to provide context
      const testFiles: string[] = [];
      try {
        const findTestFiles = async (dir: string, depth = 0): Promise<void> => {
          if (depth > 3) return; // Limit recursion depth
          
          const entries = await fs.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              await findTestFiles(fullPath, depth + 1);
            } else if (entry.isFile() && 
                      (entry.name.includes('.test.') || 
                       entry.name.includes('.spec.') ||
                       fullPath.includes('/test/') ||
                       fullPath.includes('/tests/'))) {
              testFiles.push(path.relative(cwd, fullPath));
            }
          }
        };
        
        await findTestFiles(cwd);
      } catch {
        // Ignore errors in file discovery
      }

      let output = `🧪 Running tests with ${detectedFramework}\n`;
      output += `📋 Command: ${testCommand}\n`;
      
      if (testFiles.length > 0) {
        output += `📁 Found ${testFiles.length} test files:\n`;
        testFiles.slice(0, 10).forEach(file => {
          output += `   - ${file}\n`;
        });
        if (testFiles.length > 10) {
          output += `   ... and ${testFiles.length - 10} more\n`;
        }
        output += '\n';
      }

      // Execute tests
      try {
        const startTime = Date.now();
        const { stdout, stderr } = await execAsync(testCommand, {
          cwd,
          timeout,
          maxBuffer: 1024 * 1024 // 1MB buffer
        });
        
        const duration = Date.now() - startTime;
        const combinedOutput = stdout + (stderr ? `\n${stderr}` : '');
        
        // Parse test results
        const testResults = {
          passed: 0,
          failed: 0,
          skipped: 0,
          total: 0,
          duration,
          coverage: null as any
        };
        
        // Basic parsing for common test output patterns
        const passMatches = combinedOutput.match(/(\d+)\s+(passed|passing)/gi);
        const failMatches = combinedOutput.match(/(\d+)\s+(failed|failing)/gi);
        const skipMatches = combinedOutput.match(/(\d+)\s+(skipped|pending)/gi);
        
        if (passMatches) {
          testResults.passed = parseInt(passMatches[passMatches.length - 1].match(/\d+/)![0]);
        }
        if (failMatches) {
          testResults.failed = parseInt(failMatches[failMatches.length - 1].match(/\d+/)![0]);
        }
        if (skipMatches) {
          testResults.skipped = parseInt(skipMatches[skipMatches.length - 1].match(/\d+/)![0]);
        }
        
        testResults.total = testResults.passed + testResults.failed + testResults.skipped;
        
        // Extract coverage information if present
        const coverageMatch = combinedOutput.match(/All files[^|]*\|\s*(\d+(?:\.\d+)?)\s*\|/);
        if (coverageMatch) {
          testResults.coverage = `${coverageMatch[1]}%`;
        }
        
        output += `✅ Tests completed successfully!\n`;
        output += `📊 Results:\n`;
        output += `   • Passed: ${testResults.passed}\n`;
        output += `   • Failed: ${testResults.failed}\n`;
        output += `   • Skipped: ${testResults.skipped}\n`;
        output += `   • Total: ${testResults.total}\n`;
        output += `   • Duration: ${duration}ms\n`;
        
        if (testResults.coverage) {
          output += `   • Coverage: ${testResults.coverage}\n`;
        }
        
        output += `\n📋 Full Output:\n${combinedOutput}`;
        
        return {
          framework: detectedFramework,
          command: testCommand,
          testFiles,
          results: testResults,
          success: true,
          output
        };
        
      } catch (error: any) {
        const duration = Date.now() - Date.now();
        const errorOutput = error.stdout + (error.stderr ? `\n${error.stderr}` : '');
        
        // Parse failure information
        const failureInfo = {
          passed: 0,
          failed: 0,
          total: 0,
          errors: [] as string[]
        };
        
        // Extract error details
        const errorLines = errorOutput.split('\n');
        const testErrors: string[] = [];
        
        for (let i = 0; i < errorLines.length; i++) {
          const line = errorLines[i];
          if (line.includes('FAIL') || line.includes('✕') || line.includes('Error:')) {
            testErrors.push(line);
          }
        }
        
        output += `❌ Tests failed!\n`;
        output += `📊 Partial Results:\n`;
        
        if (testErrors.length > 0) {
          output += `🐛 Errors found:\n`;
          testErrors.slice(0, 5).forEach((error, index) => {
            output += `   ${index + 1}. ${error.trim()}\n`;
          });
          if (testErrors.length > 5) {
            output += `   ... and ${testErrors.length - 5} more errors\n`;
          }
        }
        
        output += `\n📋 Full Output:\n${errorOutput}`;
        
        return {
          framework: detectedFramework,
          command: testCommand,
          testFiles,
          results: failureInfo,
          success: false,
          error: error.message,
          output
        };
      }

    } catch (error: any) {
      throw new Error(`Test execution failed: ${error.message}`);
    }
  }
});
