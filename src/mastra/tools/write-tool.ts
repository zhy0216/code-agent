import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs';
import * as path from 'path';

export const writeTool = createTool({
  id: 'write-file',
  description: `Writes content to a file on the local filesystem.

Usage:
- This tool will overwrite existing files at the provided path
- ALWAYS prefer editing existing files in the codebase using the edit tool
- NEVER write new files unless explicitly required
- The tool creates parent directories if they don't exist
- File paths can be absolute or relative

Safety:
- Always validate file paths are within safe directories
- Show confirmation of successful write operations
- Provide clear error messages if write fails`,

  inputSchema: z.object({
    filePath: z.string().describe('The path to the file to write (absolute or relative)'),
    content: z.string().describe('The content to write to the file'),
  }),

  execute: async (params) => {
    const { filePath, content } = params.context;
    let resolvedPath = filePath;
    if (!path.isAbsolute(filePath)) {
      resolvedPath = path.resolve(process.cwd(), filePath);
    }

    const exists = fs.existsSync(resolvedPath);
    
    try {
      // Ensure the directory exists
      const dir = path.dirname(resolvedPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      // Write the file
      fs.writeFileSync(resolvedPath, content, 'utf-8');

      const relativePath = path.relative(process.cwd(), resolvedPath);
      const operation = exists ? 'overwritten' : 'created';
      
      return {
        text: `File ${operation} successfully: ${relativePath}`,
        data: {
          filePath: resolvedPath,
          operation,
          size: content.length,
          lines: content.split('\n').length
        }
      };
    } catch (error) {
      throw new Error(`Failed to write file ${resolvedPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
});
