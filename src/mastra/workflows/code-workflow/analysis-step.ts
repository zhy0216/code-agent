
import { createStep } from "@mastra/core/workflows";
import { z } from "zod";
import { codeTaskSchema, analysisResultSchema } from "./schema";
import { createRepoAnalysisAgent } from "../../agents/repo-analysis-agent";

export const analyzeCodebase = createStep({
  id: 'analyze-codebase',
  description: 'Analyze the codebase structure and understand the task requirements',
  inputSchema: codeTaskSchema,
  outputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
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

    console.log('Agent analyzing codebase and understanding task...');

    // Set project path in runtime context
    runtimeContext.set('projectPath', projectPath);

    const analysisPrompt = `
Analyze this codebase and understand the following task:

Task: ${task}
Target files: ${targetFiles.length > 0 ? targetFiles.join(', ') : 'Not specified - analyze entire codebase'}
Project path: ${projectPath}

Please provide a comprehensive analysis in JSON format with the following structure:

{
  "codebaseStructure": {
    "files": ["list of important files"],
    "directories": ["list of main directories"],
    "mainFiles": ["list of entry points and key files"]
  },
  "relevantFiles": ["files most relevant to the task"],
  "dependencies": ["key dependencies and frameworks"],
  "testSetup": {
    "hasTests": boolean,
    "testFramework": "framework name or null",
    "testCommand": "command to run tests or null"
  },
  "diagnostics": [
    {
      "file": "filename",
      "severity": "error|warning|info",
      "message": "diagnostic message",
      "line": number
    }
  ]
}

Use your tools to explore the codebase, understand its structure, and identify what needs to be done for the task.
`;

    try {
      const repoAgent = createRepoAnalysisAgent();
      const response = await repoAgent.generateVNext(
        analysisPrompt,
        {
          runtimeContext,
          maxSteps: 10 // Allow multiple tool calls for comprehensive analysis
        }
      );

      const responseText = response.text || '{}';
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
      
      let analysisResult;
      try {
        analysisResult = JSON.parse(jsonStr);
      } catch (parseError) {
        console.warn('Failed to parse agent analysis results, using fallback:', parseError);
        analysisResult = {
          codebaseStructure: {
            files: [],
            directories: [],
            mainFiles: [],
          },
          relevantFiles: [],
          dependencies: [],
          testSetup: {
            hasTests: false,
            testFramework: null,
            testCommand: null,
          },
          diagnostics: [],
        };
      }

      // Ensure all required fields exist with proper defaults
      const safeAnalysisResult = {
        codebaseStructure: {
          files: analysisResult.codebaseStructure?.files || [],
          directories: analysisResult.codebaseStructure?.directories || [],
          mainFiles: analysisResult.codebaseStructure?.mainFiles || [],
        },
        relevantFiles: analysisResult.relevantFiles || [],
        dependencies: analysisResult.dependencies || [],
        testSetup: {
          hasTests: analysisResult.testSetup?.hasTests || false,
          testFramework: analysisResult.testSetup?.testFramework || undefined,
          testCommand: analysisResult.testSetup?.testCommand || undefined,
        },
        diagnostics: analysisResult.diagnostics || [],
      };

      console.log(`Agent analysis complete. Found ${safeAnalysisResult.relevantFiles.length} relevant files.`);

      return {
        task,
        analysisResult: safeAnalysisResult,
        projectPath,
        maxRetries,
        testCommand,
        skipTests,
      };
    } catch (error) {
      console.error('Failed to analyze codebase:', error);
      throw new Error(`Analysis failed: ${error}`);
    }
  },
});
