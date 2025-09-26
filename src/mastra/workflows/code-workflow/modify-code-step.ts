import { createStep } from "@mastra/core/workflows";
import { z } from "zod";
import { analysisResultSchema, modificationResultSchema } from "./schema";
import { createCodeAgent } from "../../agents/code-agent";


// Step 2: Modify the code based on the task
export const modifyCode = createStep({
  id: 'modify-code',
  description: 'Modify the code based on the task and analysis results',
  inputSchema: z.object({
    task: z.string(),
    analysisResult: analysisResultSchema,
    projectPath: z.string().optional(),
    maxRetries: z.number(),
    testCommand: z.string().optional(),
    skipTests: z.boolean(),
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

    const {
      task,
      analysisResult,
      projectPath = '.',
      maxRetries,
      testCommand,
      skipTests,
    } = inputData;

    console.log('Agent modifying code based on task and analysis...');

    // Set project path in runtime context
    runtimeContext.set('projectPath', projectPath);

    const modificationPrompt = `
Based on the analysis, implement the following task:

Task: ${task}
Project path: ${projectPath}

Codebase Analysis:
- Relevant files: ${analysisResult.relevantFiles.join(', ')}
- Dependencies: ${analysisResult.dependencies.join(', ')}
- Main files: ${analysisResult.codebaseStructure.mainFiles.join(', ')}

Existing diagnostics to consider:
${analysisResult.diagnostics.map(d => `- ${d.severity} in ${d.file}: ${d.message}`).join('\n')}

Please:
1. Read the relevant files to understand the current implementation
2. Make the necessary code changes to complete the task
3. Create any new files if needed
4. Provide a summary of changes in JSON format:

{
  "modifiedFiles": ["list of files that were modified"],
  "newFiles": ["list of files that were created"],
  "backupCreated": boolean,
  "changes": [
    {
      "file": "filename",
      "operation": "create|modify|delete",
      "description": "description of what was changed"
    }
  ]
}

Use your tools to read, edit, and create files as needed.
`;

    try {
      const codeAgent = createCodeAgent();
      const response = await codeAgent.generateVNext(
        modificationPrompt,
        {
          runtimeContext,
          maxSteps: 15 // Allow multiple tool calls for comprehensive modifications
        }
      );

      const responseText = response.text || '{}';
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : '{}';
      
      let modificationResult;
      try {
        modificationResult = JSON.parse(jsonStr);
      } catch (parseError) {
        console.warn('Failed to parse agent modification results, using fallback:', parseError);
        modificationResult = {
          modifiedFiles: [],
          newFiles: [],
          backupCreated: false,
          changes: [],
        };
      }

      // Ensure all required fields exist with proper defaults
      const safeModificationResult = {
        modifiedFiles: modificationResult.modifiedFiles || [],
        newFiles: modificationResult.newFiles || [],
        backupCreated: modificationResult.backupCreated || false,
        changes: modificationResult.changes || [],
      };

      console.log(`Agent modification complete. Modified ${safeModificationResult.modifiedFiles.length} files, created ${safeModificationResult.newFiles.length} new files.`);

      return {
        task,
        analysisResult,
        modificationResult: safeModificationResult,
        projectPath,
        maxRetries,
        testCommand,
        skipTests,
      };
    } catch (error) {
      console.error('Failed to modify code:', error);
      throw new Error(`Modification failed: ${error}`);
    }
  },
});