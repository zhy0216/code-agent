
import { createStep } from "@mastra/core/workflows";
import { z } from "zod";
import { codeTaskSchema } from "./schema";
import { createRepoAnalysisAgent } from "../../agents/repo-analysis-agent";

export const analyzeCodebase = createStep({
  id: 'analyze-codebase',
  description: 'Analyze the codebase structure and understand the task requirements',
  inputSchema: codeTaskSchema,
  outputSchema: z.object({
    task: z.string(),
    analysisResult: z.string(), // Simple text response from agent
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
      targetFiles = [],
      projectPath = '.',
      maxRetries = 3,
      testCommand,
      skipTests = false,
    } = inputData;

    console.log('Running analysis agent...');

    // Set project path in runtime context
    runtimeContext.set('projectPath', projectPath);

    const analysisPrompt = `
Analyze this codebase and understand the following task:

Task: ${task}
Target files: ${targetFiles.length > 0 ? targetFiles.join(', ') : 'Not specified - analyze entire codebase'}
Project path: ${projectPath}

Use your tools to explore the codebase, understand its structure, and identify what needs to be done for the task.
`;

    const repoAgent = createRepoAnalysisAgent();
    const response = await repoAgent.generateVNext(
      analysisPrompt,
      {
        runtimeContext,
        maxSteps: 10 // Allow multiple tool calls for comprehensive analysis
      }
    );

    return {
      task,
      analysisResult: response.text || 'Analysis completed',
      projectPath,
      maxRetries,
      testCommand,
      skipTests,
    };
  },
});
