import { createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";
import { modificationResultSchema, testResultSchema } from "./schema";
import { modifyCode } from "./modify-code-step";
import { testCode } from "./test-step";

// Nested workflow that combines modify and test steps
export const modifyAndTestWorkflow = createWorkflow({
  id: 'modify-and-test-workflow',
  inputSchema: z.object({
    task: z.string(),
    analysisResult: z.string(),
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
})
  .map(async ({ inputData }) => inputData)
  .then(modifyCode)
  .then(testCode)
  .commit();
