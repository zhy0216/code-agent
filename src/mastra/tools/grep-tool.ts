import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';
import { extractToolParams }  from './utils';


export const grepTool = createTool({
  id: 'grep-search',
  description: `A powerful search tool built on ripgrep for searching text patterns in files.

Usage:
- ALWAYS use this tool for search tasks. NEVER invoke \`grep\` or \`rg\` as a bash command
- Set pattern to search for text within files using regex patterns
- Use include parameter to filter files (e.g., "*.js", "**/*.tsx")
- Results are sorted by modification time (most recent first)
- Maximum 100 matches returned to avoid overwhelming output

Examples:
- Search for "function" in JS files: pattern="function", include="*.js"
- Find TODO comments: pattern="TODO|FIXME", include="*.{js,ts,jsx,tsx}"
- Search in specific directory: path="/specific/path", pattern="search_term"`,

  inputSchema: z.object({
    pattern: z.string().describe('The regex pattern to search for in file contents'),
    path: z.string().optional().describe('The directory to search in. Defaults to current working directory'),
    include: z.string().optional().describe('File pattern to include in search (e.g., "*.js", "*.{ts,tsx}")'),
    caseInsensitive: z.boolean().optional().default(false).describe('Whether to perform case-insensitive search'),
  }),

  execute: async (params) => {
    // Extract parameters using the utility function
    const extractedParams = extractToolParams(params);
    const { pattern, path: searchPath, include, caseInsensitive } = extractedParams;

    if (!pattern || pattern.trim().length === 0) {
      throw new Error('Search pattern is required');
    }

    const resolvedPath = searchPath ? path.resolve(searchPath) : process.cwd();

    // Check if the search path exists
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Search path does not exist: ${resolvedPath}`);
    }

    return new Promise((resolve, reject) => {
      // Build ripgrep command with proper escaping
      const args = ['-n', '--color', 'never'];
      
      if (caseInsensitive) {
        args.push('-i');
      }
      
      if (include) {
        // For ripgrep, use --type-add and --type, or use multiple --glob patterns
        // Split the include pattern if it contains braces
        if (include.includes('{') && include.includes('}')) {
          // Handle brace expansion like *.{js,ts,jsx,tsx}
          const basePattern = include.split('{')[0];
          const extensions = include.match(/\{([^}]+)\}/)?.[1].split(',') || [];
          for (const ext of extensions) {
            args.push('--glob');
            args.push(`${basePattern}${ext.trim()}`);
          }
        } else {
          args.push('--glob');
          args.push(include);
        }
      }

      // Escape the pattern to prevent shell injection
      const escapedPattern = pattern.replace(/'/g, "'\"'\"'");
      args.push(`'${escapedPattern}'`);
      args.push(`'${resolvedPath}'`);

      // Try to use ripgrep, fall back to grep
      const rgCommand = `rg ${args.join(' ')}`;
      
      exec(rgCommand, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
        // If ripgrep fails, try regular grep
        if (error && (error as any).code === 'ENOENT') {
          const grepArgs = ['-rn'];
          if (caseInsensitive) grepArgs.push('-i');
          if (include) {
            grepArgs.push('--include');
            grepArgs.push(include);
          }
          grepArgs.push(`'${escapedPattern}'`);
          grepArgs.push(`'${resolvedPath}'`);

          exec(`grep ${grepArgs.join(' ')}`, { maxBuffer: 1024 * 1024 * 10 }, (grepError, grepStdout, grepStderr) => {
            if (grepError && grepError.code !== 1) {
              reject(new Error(`Search failed: ${grepStderr || grepError.message}`));
              return;
            }
            processResults(grepStdout, resolvedPath);
          });
          return;
        }

        if (error && error.code !== 1) {
          reject(new Error(`Search failed: ${stderr || error.message}`));
          return;
        }

        processResults(stdout, resolvedPath);
      });

      function processResults(output: string, basePath: string) {
        if (!output || output.trim().length === 0) {
          resolve({
            pattern,
            path: basePath,
            matches: 0,
            truncated: false,
            results: 'No matches found'
          });
          return;
        }

        const lines = output.trim().split('\n');
        const matches: Array<{path: string, lineNum: number, lineText: string, modTime: number}> = [];

        for (const line of lines) {
          if (!line) continue;

          const [filePath, lineNumStr, ...lineTextParts] = line.split(':');
          if (!filePath || !lineNumStr || lineTextParts.length === 0) continue;

          const lineNum = parseInt(lineNumStr, 10);
          if (isNaN(lineNum)) continue;

          const lineText = lineTextParts.join(':').trim();

          try {
            const stats = fs.statSync(filePath);
            matches.push({
              path: filePath,
              modTime: stats.mtime.getTime(),
              lineNum,
              lineText,
            });
          } catch (statError) {
            // Skip files that can't be stat'ed
            continue;
          }
        }

        // Sort by modification time (most recent first)
        matches.sort((a, b) => b.modTime - a.modTime);

        const limit = 100;
        const truncated = matches.length > limit;
        const finalMatches = truncated ? matches.slice(0, limit) : matches;

        if (finalMatches.length === 0) {
          resolve({
            pattern,
            path: basePath,
            matches: 0,
            truncated: false,
            results: 'No matches found'
          });
          return;
        }

        // Format output
        const outputLines = [`Found ${finalMatches.length} matches${truncated ? ' (truncated)' : ''}\n`];
        
        let currentFile = '';
        for (const match of finalMatches) {
          if (currentFile !== match.path) {
            if (currentFile !== '') {
              outputLines.push('');
            }
            currentFile = match.path;
            const relativePath = path.relative(basePath, match.path);
            outputLines.push(`${relativePath}:`);
          }
          outputLines.push(`  Line ${match.lineNum}: ${match.lineText}`);
        }

        if (truncated) {
          outputLines.push('');
          outputLines.push('(Results are truncated. Consider using a more specific path or pattern.)');
        }

        resolve({
          pattern,
          path: basePath,
          matches: finalMatches.length,
          truncated,
          results: outputLines.join('\n')
        });
      }
    });
  }
});
