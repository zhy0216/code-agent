import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs';
import * as path from 'path';

const DEFAULT_READ_LIMIT = 2000;
const MAX_LINE_LENGTH = 2000;

export const readTool = createTool({
  id: 'read-file',
  description: `Reads a file from the local filesystem. You can access any file directly by using this tool.
Assume this tool is able to read all files on the machine. If the User provides a path to a file assume that path is valid.

Usage:
- The filePath parameter can be absolute or relative path
- By default, it reads up to 2000 lines starting from the beginning of the file
- You can optionally specify a line offset and limit (especially handy for long files)
- Any lines longer than 2000 characters will be truncated
- Results are returned using cat -n format, with line numbers starting at 1
- This tool cannot read binary files, including images
- If you read a file that exists but has empty contents you will receive a system reminder warning`,
  
  inputSchema: z.object({
    filePath: z.string().describe('The path to the file to read (absolute or relative)'),
    offset: z.number().optional().describe('The line number to start reading from (0-based)'),
    limit: z.number().optional().describe('The number of lines to read (defaults to 2000)'),
  }),

  execute: async (params) => {
    // Extract from context if available, otherwise use direct params
    const context = params.context;
    const { filePath, offset = 0, limit = DEFAULT_READ_LIMIT } = context;
    let resolvedPath = filePath;
    if (!path.isAbsolute(filePath)) {
      resolvedPath = path.resolve(process.cwd(), filePath);
    }

    // Check if file exists
    if (!fs.existsSync(resolvedPath)) {
      const dir = path.dirname(resolvedPath);
      const base = path.basename(resolvedPath);

      try {
        const dirEntries = fs.readdirSync(dir);
        const suggestions = dirEntries
          .filter(entry => 
            entry.toLowerCase().includes(base.toLowerCase()) || 
            base.toLowerCase().includes(entry.toLowerCase())
          )
          .map(entry => path.join(dir, entry))
          .slice(0, 3);

        if (suggestions.length > 0) {
          throw new Error(`File not found: ${resolvedPath}\n\nDid you mean one of these?\n${suggestions.join('\n')}`);
        }
      } catch (dirError) {
        // Directory doesn't exist or can't read it
      }

      throw new Error(`File not found: ${resolvedPath}`);
    }

    // Check if it's an image file
    const imageType = isImageFile(resolvedPath);
    if (imageType) {
      throw new Error(`This is an image file of type: ${imageType}\nUse a different tool to process images`);
    }

    // Check if it's a binary file
    const isBinary = await isBinaryFile(resolvedPath);
    if (isBinary) {
      throw new Error(`Cannot read binary file: ${resolvedPath}`);
    }

    const fileContent = fs.readFileSync(resolvedPath, 'utf-8');
    const lines = fileContent.split('\n');
    
    const requestedLines = lines.slice(offset, offset + limit).map(line => {
      return line.length > MAX_LINE_LENGTH ? line.substring(0, MAX_LINE_LENGTH) + '...' : line;
    });

    const numberedLines = requestedLines.map((line, index) => {
      return `${(index + offset + 1).toString().padStart(5, ' ')}| ${line}`;
    });

    let output = `<file name="${path.relative(process.cwd(), resolvedPath)}">\n`;
    output += numberedLines.join('\n');

    if (lines.length > offset + requestedLines.length) {
      output += `\n\n(File has more lines. Use 'offset' parameter to read beyond line ${offset + requestedLines.length})`;
    }
    output += '\n</file>';

    return {
      text: output,
      data: {
        filePath: resolvedPath,
        totalLines: lines.length,
        readLines: requestedLines.length,
        offset,
      }
    };
  }
});

function isImageFile(filePath: string): string | false {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'JPEG';
    case '.png':
      return 'PNG';
    case '.gif':
      return 'GIF';
    case '.bmp':
      return 'BMP';
    case '.webp':
      return 'WebP';
    case '.svg':
      return 'SVG';
    case '.ico':
      return 'ICO';
    default:
      return false;
  }
}

async function isBinaryFile(filePath: string): Promise<boolean> {
  const ext = path.extname(filePath).toLowerCase();
  
  // Known binary extensions
  const binaryExtensions = [
    '.zip', '.tar', '.gz', '.exe', '.dll', '.so', '.class', '.jar', '.war',
    '.7z', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods',
    '.odp', '.bin', '.dat', '.obj', '.o', '.a', '.lib', '.wasm', '.pyc', '.pyo',
    '.pdf', '.mp4', '.avi', '.mov', '.mp3', '.wav', '.flac'
  ];

  if (binaryExtensions.includes(ext)) {
    return true;
  }

  try {
    const stats = fs.statSync(filePath);
    if (stats.size === 0) return false;

    const bufferSize = Math.min(4096, stats.size);
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(bufferSize);
    const bytesRead = fs.readSync(fd, buffer, 0, bufferSize, 0);
    fs.closeSync(fd);
    const actualBuffer = buffer.slice(0, bytesRead);

    let nonPrintableCount = 0;
    for (let i = 0; i < actualBuffer.length; i++) {
      if (actualBuffer[i] === 0) return true; // null byte = binary
      if (actualBuffer[i] < 9 || (actualBuffer[i] > 13 && actualBuffer[i] < 32)) {
        nonPrintableCount++;
      }
    }

    // If >30% non-printable characters, consider it binary
    return nonPrintableCount / actualBuffer.length > 0.3;
  } catch (error) {
    return false;
  }
}
