import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

// Schema for PR information
const prInfoSchema = z.object({
  prNumber: z.string().describe('The PR number to fetch information for'),
});

const gitCommandSchema = z.object({
  command: z.string().describe('The git command to execute'),
  cwd: z.string().optional().describe('Working directory for the command'),
});

const filePathSchema = z.object({
  filePath: z.string().describe('Path to the file to analyze'),
});

const blameAnalysisSchema = z.object({
  filePath: z.string().describe('Path to the file to analyze'),
  startLine: z.number().describe('Start line number for blame analysis'),
  endLine: z.number().describe('End line number for blame analysis'),
});

const conflictResolutionSchema = z.object({
  filePath: z.string().describe('Path to the conflicted file'),
  resolvedContent: z.string().describe('The resolved content to write to the file'),
});

// Tool to fetch PR information using GitHub CLI
export const fetchPRInfoTool = createTool({
  id: 'fetch_pr_info',
  description: 'Fetch PR information including title, body, and branch names using GitHub CLI',
  inputSchema: prInfoSchema,
  execute: async ({ context }) => {
    const { prNumber } = context;
    try {
      const { stdout } = await execAsync(
        `gh pr view ${prNumber} --json title,body,headRefName,baseRefName`
      );
      return JSON.parse(stdout);
    } catch (error) {
      throw new Error(`Failed to fetch PR info: ${error}`);
    }
  },
});

// Tool to execute git commands
export const executeGitCommandTool = createTool({
  id: 'execute_git_command',
  description: 'Execute git commands with proper error handling and output capture',
  inputSchema: gitCommandSchema,
  execute: async ({ context }) => {
    const { command, cwd = process.cwd() } = context;
    try {
      const { stdout, stderr } = await execAsync(command, { cwd });
      return {
        success: true,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        command,
      };
    } catch (error: any) {
      return {
        success: false,
        stdout: error.stdout?.trim() || '',
        stderr: error.stderr?.trim() || '',
        command,
        error: error.message,
      };
    }
  },
});

// Tool to check for merge conflicts
export const checkMergeConflictsTool = createTool({
  id: 'check_merge_conflicts',
  description: 'Check for merge conflicts and list conflicted files',
  inputSchema: z.object({}),
  execute: async () => {
    try {
      // Check for unmerged files
      const { stdout: conflictFiles } = await execAsync('git status --porcelain | grep "^UU"');
      const files = conflictFiles
        .split('\n')
        .filter(line => line.trim())
        .map(line => line.substring(3).trim());

      return {
        hasConflicts: files.length > 0,
        conflictedFiles: files,
        count: files.length,
      };
    } catch (error) {
      // No conflicts found or git error
      return {
        hasConflicts: false,
        conflictedFiles: [],
        count: 0,
      };
    }
  },
});

// Tool to analyze git blame for conflict resolution
export const analyzeGitBlameTool = createTool({
  id: 'analyze_git_blame',
  description: 'Analyze git blame for specific lines to understand change history',
  inputSchema: blameAnalysisSchema,
  execute: async ({ context }) => {
    const { filePath, startLine, endLine } = context;
    try {
      const { stdout } = await execAsync(
        `git blame -L ${startLine},${endLine} HEAD -- "${filePath}"`
      );
      
      const blameLines = stdout.split('\n').map(line => {
        const match = line.match(/^([a-f0-9]+)\s+.*?\s+(\d+)\)\s+(.*)$/);
        if (match) {
          return {
            commit: match[1],
            lineNumber: parseInt(match[2]),
            content: match[3],
          };
        }
        return null;
      }).filter(Boolean);

      // Get unique commits
      const commits = [...new Set(blameLines.map(line => line?.commit))];
      
      // Fetch commit details for each unique commit
      const commitDetails = await Promise.all(
        commits.map(async (commit) => {
          if (!commit) return null;
          try {
            const { stdout: commitInfo } = await execAsync(
              `git log -1 --format="%H%n%an%n%ae%n%ad%n%s%n%b" ${commit}`
            );
            const lines = commitInfo.split('\n');
            return {
              hash: lines[0],
              author: lines[1],
              email: lines[2],
              date: lines[3],
              subject: lines[4],
              body: lines.slice(5).join('\n').trim(),
            };
          } catch {
            return null;
          }
        })
      );

      return {
        blameLines,
        commits: commitDetails.filter(Boolean),
        filePath,
        lineRange: { start: startLine, end: endLine },
      };
    } catch (error) {
      throw new Error(`Failed to analyze git blame: ${error}`);
    }
  },
});

// Tool to read file content with conflict markers
export const readConflictedFileTool = createTool({
  id: 'read_conflicted_file',
  description: 'Read a file and parse conflict markers to understand the conflict structure',
  inputSchema: filePathSchema,
  execute: async ({ context }) => {
    const { filePath } = context;
    try {
      const fs = await import('fs/promises');
      const content = await fs.readFile(filePath, 'utf-8');
      
      // Parse conflict markers
      const conflicts = [];
      const lines = content.split('\n');
      let currentConflict: any = null;
      let lineNumber = 0;

      for (const line of lines) {
        lineNumber++;
        
        if (line.startsWith('<<<<<<<')) {
          currentConflict = {
            startLine: lineNumber,
            headContent: [],
            incomingContent: [],
            currentSection: 'head',
            headBranch: line.substring(7).trim(),
          };
        } else if (line.startsWith('=======') && currentConflict) {
          currentConflict.currentSection = 'incoming';
        } else if (line.startsWith('>>>>>>>') && currentConflict) {
          currentConflict.endLine = lineNumber;
          currentConflict.incomingBranch = line.substring(7).trim();
          conflicts.push(currentConflict);
          currentConflict = null;
        } else if (currentConflict) {
          if (currentConflict.currentSection === 'head') {
            currentConflict.headContent.push(line);
          } else {
            currentConflict.incomingContent.push(line);
          }
        }
      }

      return {
        filePath,
        content,
        conflicts,
        hasConflicts: conflicts.length > 0,
        totalLines: lines.length,
      };
    } catch (error) {
      throw new Error(`Failed to read conflicted file: ${error}`);
    }
  },
});

// Tool to resolve conflicts by writing resolved content
export const resolveConflictTool = createTool({
  id: 'resolve_conflict',
  description: 'Resolve conflicts by writing the resolved content to the file',
  inputSchema: conflictResolutionSchema,
  execute: async ({ context }) => {
    const { filePath, resolvedContent } = context;
    try {
      const fs = await import('fs/promises');
      await fs.writeFile(filePath, resolvedContent, 'utf-8');
      
      // Stage the resolved file
      await execAsync(`git add "${filePath}"`);
      
      return {
        success: true,
        filePath,
        message: 'Conflict resolved and file staged',
      };
    } catch (error) {
      throw new Error(`Failed to resolve conflict: ${error}`);
    }
  },
});

// Tool to get commit details
export const getCommitDetailsTool = createTool({
  id: 'get_commit_details',
  description: 'Get detailed information about a specific commit',
  inputSchema: z.object({
    commitHash: z.string().describe('The commit hash to analyze'),
    filePath: z.string().optional().describe('Optional file path to see changes for specific file'),
  }),
  execute: async ({ context }) => {
    const { commitHash, filePath } = context;
    try {
      // Get commit metadata
      const { stdout: metaInfo } = await execAsync(
        `git show --format="%H%n%an%n%ae%n%ad%n%s%n%b" --no-patch ${commitHash}`
      );
      
      const lines = metaInfo.split('\n');
      const commitInfo = {
        hash: lines[0],
        author: lines[1],
        email: lines[2],
        date: lines[3],
        subject: lines[4],
        body: lines.slice(5).join('\n').trim(),
      };

      // Get diff if file path is provided
      let diff = null;
      if (filePath) {
        try {
          const { stdout: diffOutput } = await execAsync(
            `git show ${commitHash} -- "${filePath}"`
          );
          diff = diffOutput;
        } catch {
          // File might not exist in this commit
          diff = null;
        }
      }

      return {
        commit: commitInfo,
        diff,
        filePath,
      };
    } catch (error) {
      throw new Error(`Failed to get commit details: ${error}`);
    }
  },
});
