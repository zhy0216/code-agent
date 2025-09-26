import { createStep } from "@mastra/core/workflows";
import { z } from "zod";
import { modificationResultSchema, testResultSchema } from "./schema";
import { createTestAgent } from "../../agents/test-agent";

// Step: Test the modified code
export const testCode = createStep({
  id: 'test-code',
  description: 'Run tests to validate the code modifications',
  inputSchema: z.object({
    task: z.string(),
    analysisResult: z.string(),
    modificationResult: modificationResultSchema,
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
  }),
  outputSchema: z.object({
    task: z.string(),
    analysisResult: z.string(),
    modificationResult: modificationResultSchema,
    testResult: testResultSchema,
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }

    const {
      task,
      analysisResult,
      modificationResult,
      projectPath = '.',
      maxRetries,
      testCommand,
      skipTests,
    } = inputData;

    // If tests are skipped, return a default success result
    if (skipTests) {
      console.log('Tests skipped as requested');
      return {
        task,
        analysisResult,
        modificationResult,
        testResult: {
          success: true,
          output: 'Tests skipped',
          errors: [],
          testsRun: 0,
          testsPassed: 0,
          testsFailed: 0,
        },
        projectPath,
        maxRetries,
        testCommand,
        skipTests,
      };
    }

    console.log('Running tests to validate code modifications...');

    // Set project path in runtime context
    runtimeContext.set('projectPath', projectPath);

    const testPrompt = `
Run tests to validate the recent code modifications:

Task: ${task}
Project path: ${projectPath}
Test command: ${testCommand || 'auto-detect'}

Modified files: ${modificationResult.modifiedFiles.join(', ')}
New files: ${modificationResult.newFiles.join(', ')}

Changes made:
${modificationResult.changes.map(change => 
  `- ${change.operation} ${change.file}: ${change.description}`
).join('\n')}

Please:
1. Run the appropriate test command for this project
2. Parse the test results carefully
3. Identify any failures and categorize the errors
4. Return the results in the required JSON format

Return a JSON object with the test results:
{
  "success": boolean,
  "output": string,
  "errors": [
    {
      "file": string (optional),
      "message": string,
      "line": number (optional),
      "type": "syntax" | "runtime" | "test" | "lint"
    }
  ],
  "testsRun": number,
  "testsPassed": number,
  "testsFailed": number
}
`;

    try {
      const testAgent = createTestAgent();
      const response = await testAgent.generateVNext(
        testPrompt,
        {
          runtimeContext,
          maxSteps: 10 // Allow multiple tool calls for comprehensive testing
        }
      );

      const responseText = response.text || '{}';
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
      
      let testResult;
      try {
        testResult = JSON.parse(jsonStr);
      } catch (parseError) {
        console.warn('Failed to parse agent test results, using fallback:', parseError);
        testResult = {
          success: false,
          output: responseText,
          errors: [{
            message: 'Failed to parse test results',
            type: 'runtime'
          }],
          testsRun: 0,
          testsPassed: 0,
          testsFailed: 1,
        };
      }

      // Ensure all required fields exist with proper defaults
      const safeTestResult = {
        success: testResult.success || false,
        output: testResult.output || '',
        errors: testResult.errors || [],
        testsRun: testResult.testsRun || 0,
        testsPassed: testResult.testsPassed || 0,
        testsFailed: testResult.testsFailed || 0,
      };

      console.log(`Test execution complete. ${safeTestResult.testsPassed}/${safeTestResult.testsRun} tests passed.`);

      return {
        task,
        analysisResult,
        modificationResult,
        testResult: safeTestResult,
        projectPath,
        maxRetries,
        testCommand,
        skipTests,
      };
    } catch (error) {
      console.error('Failed to run tests:', error);
      
      // Return a failed test result instead of throwing
      return {
        task,
        analysisResult,
        modificationResult,
        testResult: {
          success: false,
          output: `Test execution failed: ${error}`,
          errors: [{
            message: `Test execution failed: ${error}`,
            type: 'runtime' as const
          }],
          testsRun: 0,
          testsPassed: 0,
          testsFailed: 1,
        },
        projectPath,
        maxRetries,
        testCommand,
        skipTests,
      };
    }
  },
});
