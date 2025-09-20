import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import { exec } from 'child_process';
import * as path from 'path';

const MAX_OUTPUT_LENGTH = 30_000;
const DEFAULT_TIMEOUT = 2 * 60 * 1000; // 2 minutes
const MAX_TIMEOUT = 10 * 60 * 1000; // 10 minutes

export const bashTool = createTool({
  id: 'bash-command',
  description: `Executes a given bash command with optional timeout, ensuring proper handling and security measures.

Before executing the command, please follow these steps:

1. Directory Verification:
   - If the command will create new directories or files, first verify the parent directory exists
   - For example, before running "mkdir foo/bar", check that "foo" exists

2. Command Execution:
   - Always quote file paths that contain spaces with double quotes
   - Examples: cd "/Users/name/My Documents" (correct), cd /Users/name/My Documents (incorrect)
   - After ensuring proper quoting, execute the command
   - Capture the output of the command

Usage notes:
  - The command argument is required
  - You can specify an optional timeout in milliseconds (up to 600000ms / 10 minutes)
  - If not specified, commands will timeout after 120000ms (2 minutes)
  - If output exceeds 30000 characters, it will be truncated
  - Avoid using search commands like \`find\` and \`grep\` - use dedicated search tools instead
  - When issuing multiple commands, use ';' or '&&' operator to separate them
  - Try to maintain your current working directory by using absolute paths and avoiding \`cd\``,

  inputSchema: z.object({
    command: z.string().describe('The bash command to execute'),
    timeout: z.number().optional().describe('Optional timeout in milliseconds (max 600000)'),
    description: z.string().describe('Clear, concise description of what this command does in 5-10 words'),
  }),

  execute: async (params) => {
    console.log('DEBUG: bashTool params received:', JSON.stringify(params, null, 2));
    // Extract from context if available, otherwise use direct params
    const context = params.context || params;
    const { command, timeout: userTimeout, description } = context;
    const timeout = Math.min(userTimeout ?? DEFAULT_TIMEOUT, MAX_TIMEOUT);

    // Basic command validation
    if (!command || command.trim().length === 0) {
      console.log('DEBUG: command is empty or undefined:', command);
      throw new Error('Command cannot be empty');
    }

    // Security check for dangerous commands
    const dangerousCommands = ['rm -rf /', 'sudo rm -rf', 'format', 'fdisk', 'mkfs'];
    const lowerCommand = command.toLowerCase();
    
    if (dangerousCommands.some(dangerous => lowerCommand.includes(dangerous))) {
      throw new Error('Command contains potentially dangerous operations and is not allowed');
    }

    return new Promise((resolve, reject) => {
      const childProcess = exec(command, {
        cwd: process.cwd(),
        timeout,
        maxBuffer: MAX_OUTPUT_LENGTH,
      });

      let output = '';
      let errorOutput = '';

      childProcess.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString();
      });

      childProcess.stderr?.on('data', (chunk: Buffer) => {
        errorOutput += chunk.toString();
      });

      childProcess.on('close', (exitCode: number | null) => {
        const fullOutput = output + (errorOutput ? '\n' + errorOutput : '');
        
        let finalOutput = fullOutput;
        if (finalOutput.length > MAX_OUTPUT_LENGTH) {
          finalOutput = finalOutput.slice(0, MAX_OUTPUT_LENGTH);
          finalOutput += '\n\n(Output was truncated due to length limit)';
        }

        const result = {
          command,
          description,
          exitCode,
          output: finalOutput,
          success: exitCode === 0,
          truncated: fullOutput.length > MAX_OUTPUT_LENGTH
        };

        if (exitCode === 0) {
          resolve(result);
        } else {
          reject(new Error(`Command failed with exit code ${exitCode}:\n${finalOutput}`));
        }
      });

      childProcess.on('error', (error: Error) => {
        reject(new Error(`Failed to execute command: ${error.message}`));
      });

      // Handle timeout
      setTimeout(() => {
        if (!childProcess.killed) {
          childProcess.kill('SIGTERM');
          reject(new Error(`Command timed out after ${timeout}ms`));
        }
      }, timeout);
    });
  }
});
