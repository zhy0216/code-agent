import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { createCodeAgent } from '../../agents/code-agent';
import { codeTaskSchema, analysisResultSchema, testResultSchema, modificationResultSchema } from './schema';
import { analyzeCodebase } from './analysis-step';
import { modifyCode } from './modify-code-step';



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
- Test command: ${analysisResult.testSetup.testCommand || 'npm test'}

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


// Step 4: One iteration of fix and re-test (for workflow.dountil)
const fixAndRetest = createStep({
  id: 'fix-and-retest',
  description: 'Apply fixes for current errors and re-run tests once',
  inputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
    modificationResult: modificationResultSchema,
    testResult: testResultSchema,
    maxRetries: z.number(),
    projectPath: z.string().optional(),
    retryCount: z.number().optional(),
  }),
  outputSchema: z.object({
    // Fields to allow further iterations
    task: z.string(),
    analysisResult: analysisResultSchema,
    modificationResult: modificationResultSchema,
    testResult: testResultSchema,
    maxRetries: z.number(),
    projectPath: z.string().optional(),
    retryCount: z.number(),
    // Final reporting fields (match workflow output)
    success: z.boolean(),
    message: z.string(),
    modifiedFiles: z.array(z.string()),
    newFiles: z.array(z.string()),
    testResults: z.object({
      testsRun: z.number(),
      testsPassed: z.number(),
      testsFailed: z.number(),
    }),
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

    const {
      task,
      analysisResult,
      modificationResult,
      testResult,
      maxRetries,
      projectPath = '.',
      retryCount: priorRetryCount,
    } = inputData;

    let retryCount = priorRetryCount ?? 0;

    // If already successful or no retries left, finish without changes
    if (testResult.success || retryCount >= maxRetries) {
      return {
        task,
        analysisResult,
        modificationResult,
        testResult,
        maxRetries,
        projectPath,
        retryCount,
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
        fixesApplied: [],
      };
    }

    // Apply fixes (reuse logic similar to fixErrors)
    const errorFixPrompt = `
Fix the following errors found during testing:

Task: ${task}
Modified files: ${modificationResult.modifiedFiles.join(', ')}
New files: ${modificationResult.newFiles.join(', ')}

Errors to fix:
${testResult.errors
  .map((err) => `- ${err.type} error in ${err.file || 'unknown file'} at line ${err.line || 'unknown'}: ${err.message}`)
  .join('\n')}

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

    let fixesApplied: Array<{ file: string; error: string; fix: string }> = [];
    try {
      runtimeContext.set('projectPath', projectPath);
      const codeAgent = createCodeAgent();
      const fixResponse = await codeAgent.generateVNext(errorFixPrompt, {
        runtimeContext,
        maxSteps: 15,
      });
      const responseText = fixResponse.text || '{}';
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
      try {
        const parsed = JSON.parse(jsonStr);
        fixesApplied = parsed.fixesApplied || [];
      } catch {
        fixesApplied = [];
      }
    } catch {
      fixesApplied = [];
    }

    // Re-run tests (reuse logic similar to testChanges)
    const testingPrompt = `
Validate the code changes by running tests and diagnostics.

Modified files: ${modificationResult.modifiedFiles.join(', ')}
New files: ${modificationResult.newFiles.join(', ')}
Project path: ${projectPath}

Test setup from analysis:
- Has tests: ${analysisResult.testSetup.hasTests}
- Test framework: ${analysisResult.testSetup.testFramework}
- Test command: ${analysisResult.testSetup.testCommand || 'npm test'}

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

    let newTestResult: any;
    try {
      runtimeContext.set('projectPath', projectPath);
      const codeAgent = createCodeAgent();
      const testingResponse = await codeAgent.generateVNext(testingPrompt, {
        runtimeContext,
        maxSteps: 10,
      });
      const responseText = testingResponse.text || '{}';
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
      try {
        newTestResult = JSON.parse(jsonStr);
      } catch {
        newTestResult = {
          success: false,
          output: 'Agent testing failed - could not parse results',
          errors: [{ message: 'Agent testing execution failed', type: 'runtime' }],
          testsRun: 0,
          testsPassed: 0,
          testsFailed: 0,
        };
      }
    } catch (e) {
      newTestResult = {
        success: false,
        output: `Agent testing failed: ${e}`,
        errors: [{ message: `Agent testing execution failed: ${e}`, type: 'runtime' }],
        testsRun: 0,
        testsPassed: 0,
        testsFailed: 0,
      };
    }

    retryCount += 1;

    return {
      // Preserve fields for next iteration
      task,
      analysisResult,
      modificationResult,
      testResult: {
        success: !!newTestResult.success,
        output: newTestResult.output || 'No output available',
        errors: newTestResult.errors || [],
        testsRun: newTestResult.testsRun || 0,
        testsPassed: newTestResult.testsPassed || 0,
        testsFailed: newTestResult.testsFailed || 0,
      },
      maxRetries,
      projectPath,
      retryCount,
      // Reporting fields (match workflow output)
      success: !!newTestResult.success,
      message: newTestResult.success
        ? `Code task completed successfully after ${retryCount} attempt(s)`
        : `Code task still failing with ${newTestResult.errors?.length || 0} error(s) after ${retryCount} attempt(s)`,
      modifiedFiles: modificationResult.modifiedFiles,
      newFiles: modificationResult.newFiles,
      testResults: {
        testsRun: newTestResult.testsRun || 0,
        testsPassed: newTestResult.testsPassed || 0,
        testsFailed: newTestResult.testsFailed || 0,
      },
      fixesApplied,
    };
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
  .dountil(
    fixAndRetest,
    async ({ inputData }) => {
      // Continue looping while tests are failing and retries remain
      const retryCount = inputData.retryCount ?? 0;
      return !inputData.testResult.success && retryCount < inputData.maxRetries;
    },
  );

codeWorkflow.commit();

export { codeWorkflow };
