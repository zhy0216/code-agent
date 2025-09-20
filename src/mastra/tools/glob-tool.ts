import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs';
import * as path from 'path';
import * as glob from 'glob';
import { extractToolParams }  from './utils';

export const globTool = createTool({
  id: 'glob-search',
  description: `Pattern-based file matching using glob patterns for finding files by name/path patterns.

Usage:
- Use glob patterns like "*.js", "src/**/*.ts", "test/**/test-*.{js,ts}"
- Supports wildcards: * (any characters), ** (recursive directories), ? (single character)
- Supports brace expansion: {js,ts,jsx,tsx} for multiple extensions
- Results sorted by modification time (most recent first)
- Limited to 100 results to prevent overwhelming output

Examples:
- Find all JS files: "*.js" or "**/*.js" 
- Find TypeScript files in src: "src/**/*.{ts,tsx}"
- Find test files: "**/*test*.{js,ts}" or "test/**/*.spec.js"
- Find config files: "*config*" or "*.config.{js,json,yml}"`,

  inputSchema: z.object({
    pattern: z.string().describe('The glob pattern to match files against (e.g., "*.js", "src/**/*.ts")'),
    path: z.string().optional().describe('The directory to search in. Defaults to current working directory'),
    ignoreCase: z.boolean().optional().default(false).describe('Whether to ignore case in pattern matching'),
  }),

  execute: async (params) => {
    // Extract parameters using the utility function
    const extractedParams = extractToolParams(params);
    const { pattern, path: searchPath, ignoreCase } = extractedParams;

    if (!pattern || pattern.trim().length === 0) {
      throw new Error('Glob pattern is required');
    }

    const resolvedPath = searchPath ? path.resolve(searchPath) : process.cwd();

    // Check if the search path exists
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Search path does not exist: ${resolvedPath}`);
    }

    const stats = fs.statSync(resolvedPath);
    if (!stats.isDirectory()) {
      throw new Error(`Search path must be a directory: ${resolvedPath}`);
    }

    return new Promise(async (resolve, reject) => {
      // Build the full pattern with the search path
      const fullPattern = path.join(resolvedPath, pattern);
      
      const globOptions = {
        cwd: resolvedPath,
        absolute: true,
        nocase: ignoreCase,
        ignore: [
          '**/node_modules/**',
          '**/.git/**',
          '**/dist/**',
          '**/build/**',
          '**/.cache/**',
          '**/coverage/**',
          '**/.venv/**',
          '**/venv/**',
          '**/__pycache__/**',
          '**/.DS_Store',
          '**/Thumbs.db'
        ]
      };

      try {
        const matches = await glob.glob(pattern, globOptions);

        if (!matches || matches.length === 0) {
          resolve({
            pattern,
            path: resolvedPath,
            matches: 0,
            truncated: false,
            results: 'No files found'
          });
          return;
        }

        // Get file stats for sorting
        const filesWithStats: Array<{path: string, mtime: number}> = [];
        
        for (const match of matches) {
          try {
            const fileStat = fs.statSync(match);
            filesWithStats.push({
              path: match,
              mtime: fileStat.mtime.getTime()
            });
          } catch (statError) {
            // Skip files we can't stat
            continue;
          }
        }

        // Sort by modification time (most recent first)
        filesWithStats.sort((a, b) => b.mtime - a.mtime);

        const limit = 100;
        const truncated = filesWithStats.length > limit;
        const finalFiles = truncated ? filesWithStats.slice(0, limit) : filesWithStats;

        if (finalFiles.length === 0) {
          resolve({
            pattern,
            path: resolvedPath,
            matches: 0,
            truncated: false,
            results: 'No accessible files found'
          });
          return;
        }

        // Format output
        const outputLines = [`Found ${finalFiles.length} files${truncated ? ' (truncated)' : ''}\n`];
        
        for (const file of finalFiles) {
          const relativePath = path.relative(resolvedPath, file.path);
          outputLines.push(relativePath || path.basename(file.path));
        }

        if (truncated) {
          outputLines.push('');
          outputLines.push('(Results are truncated. Consider using a more specific pattern.)');
        }

        resolve({
          pattern,
          path: resolvedPath,
          matches: finalFiles.length,
          truncated,
          results: outputLines.join('\n')
        });
      } catch (error) {
        reject(new Error(`Glob search failed: ${error instanceof Error ? error.message : String(error)}`));
      }
    });
  }
});
