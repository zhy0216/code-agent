import { createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { codeTaskSchema } from './schema';
import { analyzeCodebase } from './analysis-step';
import { modifyAndTestWorkflow } from './modify-and-test-workflow';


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
  .dountil(
    modifyAndTestWorkflow,
    async ({ inputData }) => {
      // Continue looping if tests failed and we haven't exceeded max retries
      if (!inputData.testResult.success && inputData.maxRetries > 0) {
        console.log(`Tests failed. ${inputData.maxRetries} retries remaining.`);
        // Decrement retry count for next iteration
        inputData.maxRetries -= 1;
        return false; // Continue the loop
      }
      
      // Stop looping if tests passed or no retries left
      console.log(inputData.testResult.success ? 'Tests passed! Workflow complete.' : 'Max retries reached.');
      return true; // Exit the loop
    },
  );

codeWorkflow.commit();

export { codeWorkflow };
