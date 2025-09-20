import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs';
import * as path from 'path';

const IGNORE_PATTERNS = [
  'node_modules/',
  '__pycache__/',
  '.git/',
  'dist/',
  'build/',
  'target/',
  'vendor/',
  'bin/',
  'obj/',
  '.idea/',
  '.vscode/',
  '.zig-cache/',
  'zig-out',
  '.coverage',
  'coverage/',
  'tmp/',
  'temp/',
  '.cache/',
  'cache/',
  'logs/',
  '.venv/',
  'venv/',
  'env/',
  '.DS_Store',
  'Thumbs.db'
];

const LIMIT = 100;

export const listTool = createTool({
  id: 'list-directory',
  description: `Lists files and directories in a given path in a tree-like structure.

Usage:
- Provides a hierarchical view of directories and files
- Automatically ignores common build/cache directories (node_modules, .git, etc.)
- Limits results to 100 items to prevent overwhelming output
- Use this instead of \`ls\` bash command for better formatted output

Features:
- Shows directory structure as a tree
- Filters out common ignore patterns
- Sorts directories and files alphabetically
- Indicates if results are truncated due to limits`,

  inputSchema: z.object({
    path: z.string().optional().describe('The directory path to list. Defaults to current working directory'),
    ignore: z.array(z.string()).optional().describe('Additional glob patterns to ignore'),
    showHidden: z.boolean().optional().default(false).describe('Whether to show hidden files and directories'),
  }),

  execute: async (params) => {
    const { path: searchPath, ignore = [], showHidden = false } = params.context;
    
    const resolvedPath = searchPath ? path.resolve(searchPath) : process.cwd();

    // Verify the path exists and is a directory
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Path does not exist: ${resolvedPath}`);
    }

    const stats = fs.statSync(resolvedPath);
    if (!stats.isDirectory()) {
      throw new Error(`Path is not a directory: ${resolvedPath}`);
    }

    // Combine default ignore patterns with user-provided ones
    const allIgnorePatterns = [...IGNORE_PATTERNS, ...ignore];

    function shouldIgnore(itemPath: string, itemName: string): boolean {
      // Check if hidden file/directory should be ignored
      if (!showHidden && itemName.startsWith('.')) {
        return true;
      }

      // Check against ignore patterns
      return allIgnorePatterns.some(pattern => {
        if (pattern.endsWith('/')) {
          return itemPath.includes(pattern) || itemName === pattern.slice(0, -1);
        }
        return itemName === pattern || itemPath.includes(pattern);
      });
    }

    function walkDirectory(dirPath: string, maxDepth: number = 3, currentDepth: number = 0): any {
      if (currentDepth > maxDepth) {
        return { files: [], directories: [], truncated: true };
      }

      try {
        const items = fs.readdirSync(dirPath);
        const files: string[] = [];
        const directories: Array<{name: string, contents?: any}> = [];
        let itemCount = 0;
        let truncated = false;

        for (const item of items.sort()) {
          if (itemCount >= LIMIT) {
            truncated = true;
            break;
          }

          const itemPath = path.join(dirPath, item);
          const relativePath = path.relative(resolvedPath, itemPath);

          if (shouldIgnore(relativePath, item)) {
            continue;
          }

          try {
            const itemStats = fs.statSync(itemPath);
            
            if (itemStats.isDirectory()) {
              const subDir = {
                name: item,
                contents: walkDirectory(itemPath, maxDepth, currentDepth + 1)
              };
              directories.push(subDir);
            } else {
              files.push(item);
            }
            
            itemCount++;
          } catch (error) {
            // Skip items we can't stat (permission issues, etc.)
            continue;
          }
        }

        return { files, directories, truncated };
      } catch (error) {
        return { files: [], directories: [], error: `Cannot read directory: ${error instanceof Error ? error.message : String(error)}` };
      }
    }

    function renderTree(dirData: any, indent: string = '', isLast: boolean = true): string[] {
      const lines: string[] = [];
      
      if (dirData.error) {
        lines.push(`${indent}Error: ${dirData.error}`);
        return lines;
      }

      // Render directories first
      for (let i = 0; i < dirData.directories.length; i++) {
        const dir = dirData.directories[i];
        const isLastDir = i === dirData.directories.length - 1 && dirData.files.length === 0;
        const prefix = isLastDir ? '└── ' : '├── ';
        const nextIndent = indent + (isLastDir ? '    ' : '│   ');
        
        lines.push(`${indent}${prefix}${dir.name}/`);
        
        if (dir.contents) {
          lines.push(...renderTree(dir.contents, nextIndent, isLastDir));
        }
      }

      // Render files
      for (let i = 0; i < dirData.files.length; i++) {
        const file = dirData.files[i];
        const isLastFile = i === dirData.files.length - 1;
        const prefix = isLastFile ? '└── ' : '├── ';
        
        lines.push(`${indent}${prefix}${file}`);
      }

      if (dirData.truncated) {
        lines.push(`${indent}... (truncated - too many items)`);
      }

      return lines;
    }

    const dirData = walkDirectory(resolvedPath);
    const treeLines = renderTree(dirData);
    
    const totalItems = (dirData.files?.length || 0) + (dirData.directories?.length || 0);
    const output = [
      `${resolvedPath}/`,
      ...treeLines,
      '',
      `Total items: ${totalItems}${dirData.truncated ? ' (truncated)' : ''}`
    ].join('\n');

    return {
      path: resolvedPath,
      totalItems,
      truncated: dirData.truncated,
      output
    };
  }
});
