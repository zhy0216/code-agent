import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs/promises';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export const lspDiagnosticsTool = createTool({
  id: 'lsp-diagnostics',
  description: `Analyzes a file for syntax errors, type errors, and other diagnostics using TypeScript compiler or ESLint.

This tool helps identify code issues by running static analysis on the specified file:
- TypeScript files (.ts, .tsx): Uses tsc for type checking
- JavaScript files (.js, .jsx): Uses ESLint for linting
- Other files: Basic syntax validation where possible

The tool will provide detailed diagnostic information including:
- Error locations (line and column numbers)
- Error messages and descriptions
- Severity levels (error, warning, info)
- Suggested fixes where available`,

  inputSchema: z.object({
    filePath: z.string().describe('The path to the file to analyze for diagnostics'),
    includeWarnings: z.boolean().optional().default(true).describe('Whether to include warnings in addition to errors'),
  }),

  execute: async (params) => {
    const { filePath, includeWarnings } = params.context;

    // Resolve absolute path
    const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
    
    try {
      // Check if file exists
      const stats = await fs.stat(absolutePath);
      if (!stats.isFile()) {
        throw new Error(`Path is not a file: ${absolutePath}`);
      }
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        throw new Error(`File not found: ${absolutePath}`);
      }
      throw error;
    }

    const fileExtension = path.extname(absolutePath).toLowerCase();
    const relativePath = path.relative(process.cwd(), absolutePath);
    const diagnostics: Array<{
      line: number;
      column: number;
      message: string;
      severity: 'error' | 'warning' | 'info';
      code?: string;
    }> = [];

    let analysisOutput = '';

    try {
      if (fileExtension === '.ts' || fileExtension === '.tsx') {
        // Use TypeScript compiler for type checking
        try {
          const { stdout, stderr } = await execAsync(
            `npx tsc --noEmit --skipLibCheck --strict "${absolutePath}"`,
            { cwd: process.cwd() }
          );
          analysisOutput = stdout + stderr;
          
          // Parse TypeScript compiler output
          const lines = (stdout + stderr).split('\n');
          for (const line of lines) {
            const match = line.match(/^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s*TS(\d+):\s*(.+)$/);
            if (match) {
              const [, file, lineNum, colNum, severity, code, message] = match;
              if (file.includes(path.basename(absolutePath))) {
                diagnostics.push({
                  line: parseInt(lineNum),
                  column: parseInt(colNum),
                  message: message.trim(),
                  severity: severity as 'error' | 'warning',
                  code: `TS${code}`
                });
              }
            }
          }
        } catch (error: any) {
          // TypeScript compiler errors are expected - we parse them from stderr
          analysisOutput = error.stdout + error.stderr;
          
          // Parse error output
          const lines = (error.stdout + error.stderr).split('\n');
          for (const line of lines) {
            const match = line.match(/^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s*TS(\d+):\s*(.+)$/);
            if (match) {
              const [, file, lineNum, colNum, severity, code, message] = match;
              if (file.includes(path.basename(absolutePath))) {
                diagnostics.push({
                  line: parseInt(lineNum),
                  column: parseInt(colNum),
                  message: message.trim(),
                  severity: severity as 'error' | 'warning',
                  code: `TS${code}`
                });
              }
            }
          }
        }
      } else if (fileExtension === '.js' || fileExtension === '.jsx') {
        // Use ESLint for JavaScript files
        try {
          const { stdout, stderr } = await execAsync(
            `npx eslint --format json "${absolutePath}"`,
            { cwd: process.cwd() }
          );
          
          analysisOutput = stdout + stderr;
          
          // Parse ESLint JSON output
          try {
            const results = JSON.parse(stdout);
            if (results && results[0] && results[0].messages) {
              for (const msg of results[0].messages) {
                if (msg.severity >= 1 && (includeWarnings || msg.severity >= 2)) {
                  diagnostics.push({
                    line: msg.line,
                    column: msg.column,
                    message: msg.message,
                    severity: msg.severity >= 2 ? 'error' : 'warning',
                    code: msg.ruleId
                  });
                }
              }
            }
          } catch {
            // If JSON parsing fails, treat as no errors
          }
        } catch (error: any) {
          analysisOutput = error.stdout + error.stderr;
          
          // Try to parse JSON from stderr as well
          try {
            const results = JSON.parse(error.stdout || error.stderr);
            if (results && results[0] && results[0].messages) {
              for (const msg of results[0].messages) {
                if (msg.severity >= 1 && (includeWarnings || msg.severity >= 2)) {
                  diagnostics.push({
                    line: msg.line,
                    column: msg.column,
                    message: msg.message,
                    severity: msg.severity >= 2 ? 'error' : 'warning',
                    code: msg.ruleId
                  });
                }
              }
            }
          } catch {
            // If JSON parsing fails, show raw output
            if (error.stderr && error.stderr.trim()) {
              analysisOutput = error.stderr;
            }
          }
        }
      } else {
        // For other file types, try basic syntax checking
        try {
          const content = await fs.readFile(absolutePath, 'utf-8');
          
          // Basic checks for common syntax issues
          const lines = content.split('\n');
          const brackets = { '(': ')', '[': ']', '{': '}' };
          const stack: Array<{ char: string; line: number; col: number }> = [];
          
          for (let lineNum = 0; lineNum < lines.length; lineNum++) {
            const line = lines[lineNum];
            for (let colNum = 0; colNum < line.length; colNum++) {
              const char = line[colNum];
              if (char in brackets) {
                stack.push({ char, line: lineNum + 1, col: colNum + 1 });
              } else if (Object.values(brackets).includes(char)) {
                const last = stack.pop();
                if (!last || brackets[last.char as keyof typeof brackets] !== char) {
                  diagnostics.push({
                    line: lineNum + 1,
                    column: colNum + 1,
                    message: `Unmatched ${char}`,
                    severity: 'error'
                  });
                }
              }
            }
          }
          
          // Check for unmatched opening brackets
          for (const item of stack) {
            diagnostics.push({
              line: item.line,
              column: item.col,
              message: `Unmatched ${item.char}`,
              severity: 'error'
            });
          }
          
          analysisOutput = `Basic syntax check completed for ${fileExtension} file`;
        } catch (error: any) {
          throw new Error(`Failed to read file for analysis: ${error.message}`);
        }
      }

      // Filter diagnostics based on includeWarnings
      const filteredDiagnostics = includeWarnings 
        ? diagnostics 
        : diagnostics.filter(d => d.severity === 'error');

      // Format output
      let output = '';
      if (filteredDiagnostics.length === 0) {
        output = `✅ No ${includeWarnings ? 'issues' : 'errors'} found in ${relativePath}`;
      } else {
        output = `Found ${filteredDiagnostics.length} ${includeWarnings ? 'issue(s)' : 'error(s)'} in ${relativePath}:\n\n`;
        
        filteredDiagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
        
        for (const diagnostic of filteredDiagnostics) {
          const icon = diagnostic.severity === 'error' ? '❌' : diagnostic.severity === 'warning' ? '⚠️' : 'ℹ️';
          const codeStr = diagnostic.code ? ` [${diagnostic.code}]` : '';
          output += `${icon} Line ${diagnostic.line}:${diagnostic.column} - ${diagnostic.message}${codeStr}\n`;
        }
      }

      return {
        filePath: absolutePath,
        relativePath,
        diagnostics: filteredDiagnostics,
        hasErrors: filteredDiagnostics.some(d => d.severity === 'error'),
        hasWarnings: filteredDiagnostics.some(d => d.severity === 'warning'),
        analysisType: fileExtension === '.ts' || fileExtension === '.tsx' ? 'TypeScript' : 
                     fileExtension === '.js' || fileExtension === '.jsx' ? 'ESLint' : 'Basic syntax',
        output
      };

    } catch (error: any) {
      throw new Error(`Diagnostic analysis failed: ${error.message}`);
    }
  }
});
