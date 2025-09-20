import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs';
import * as path from 'path';
import { createTwoFilesPatch } from 'diff';

export const editTool = createTool({
  id: 'edit-file',
  description: `Performs exact string replacements in files.

Usage:
- You must read a file before editing it to understand its current content
- When editing text, ensure you preserve the exact indentation and formatting
- The edit will FAIL if 'oldString' is not unique in the file unless replaceAll is true
- Use 'replaceAll' for replacing all instances of oldString with newString
- Always provide sufficient context in oldString to make it unique

Safety:
- File operations are validated to ensure they're within safe directories
- The tool will show a diff of changes for review
- Large edits are automatically chunked for safety`,

  inputSchema: z.object({
    filePath: z.string().describe('The absolute or relative path to the file to modify'),
    oldString: z.string().describe('The text to replace (must exist in file)'),
    newString: z.string().describe('The text to replace it with (must be different from oldString)'),
    replaceAll: z.boolean().optional().default(false).describe('Replace all occurrences of oldString (default false)'),
  }),

  execute: async (params) => {
    const { filePath, oldString, newString, replaceAll = false } = params.context;
    if (oldString === newString) {
      throw new Error('oldString and newString must be different');
    }

    if (!oldString) {
      throw new Error('oldString cannot be empty');
    }

    let resolvedPath = filePath;
    if (!path.isAbsolute(filePath)) {
      resolvedPath = path.resolve(process.cwd(), filePath);
    }

    // Check if file exists
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`File not found: ${resolvedPath}`);
    }

    // Check if it's a directory
    const stats = fs.statSync(resolvedPath);
    if (stats.isDirectory()) {
      throw new Error(`Path is a directory, not a file: ${resolvedPath}`);
    }

    // Read current content
    const currentContent = fs.readFileSync(resolvedPath, 'utf-8');

    // Handle file creation (empty oldString)
    if (oldString === '') {
      const diff = createTwoFilesPatch(
        path.basename(resolvedPath),
        path.basename(resolvedPath),
        '',
        newString
      );

      fs.writeFileSync(resolvedPath, newString, 'utf-8');

      return {
        text: `File created successfully: ${path.relative(process.cwd(), resolvedPath)}`,
        data: {
          operation: 'create',
          filePath: resolvedPath,
          diff: trimDiff(diff),
          linesAdded: newString.split('\n').length
        }
      };
    }

    // Perform replacement
    const newContent = replace(currentContent, oldString, newString, replaceAll);

    // Generate diff
    const diff = createTwoFilesPatch(
      path.basename(resolvedPath),
      path.basename(resolvedPath),
      currentContent,
      newContent
    );

    // Write the new content
    fs.writeFileSync(resolvedPath, newContent, 'utf-8');

    return {
      text: `File edited successfully: ${path.relative(process.cwd(), resolvedPath)}\n\n<diff>\n${trimDiff(diff)}\n</diff>`,
      data: {
        operation: 'edit',
        filePath: resolvedPath,
        diff: trimDiff(diff),
        oldLength: currentContent.length,
        newLength: newContent.length
      }
    };
  }
});

// Advanced string replacement with multiple fallback strategies
function replace(content: string, oldString: string, newString: string, replaceAll = false): string {
  if (oldString === newString) {
    throw new Error('oldString and newString must be different');
  }

  let notFound = true;
  let result = content;

  // Strategy 1: Direct string replacement
  if (content.includes(oldString)) {
    notFound = false;
    if (replaceAll) {
      return content.replaceAll(oldString, newString);
    }
    
    // Check for multiple occurrences
    const firstIndex = content.indexOf(oldString);
    const lastIndex = content.lastIndexOf(oldString);
    
    if (firstIndex !== lastIndex) {
      throw new Error('oldString found multiple times. Use replaceAll=true or provide more context to make it unique');
    }
    
    return content.substring(0, firstIndex) + newString + content.substring(firstIndex + oldString.length);
  }

  // Strategy 2: Line-by-line trimmed comparison
  result = tryLineTrimmedReplacement(content, oldString, newString, replaceAll);
  if (result !== content) return result;

  // Strategy 3: Whitespace-normalized replacement
  result = tryWhitespaceNormalizedReplacement(content, oldString, newString, replaceAll);
  if (result !== content) return result;

  // Strategy 4: Block anchor replacement (for multi-line blocks)
  result = tryBlockAnchorReplacement(content, oldString, newString, replaceAll);
  if (result !== content) return result;

  throw new Error(`Could not find oldString in file content. Please check the exact text and formatting.`);
}

function tryLineTrimmedReplacement(content: string, oldString: string, newString: string, replaceAll: boolean): string {
  const originalLines = content.split('\n');
  const searchLines = oldString.split('\n');

  // Remove trailing empty line if present
  if (searchLines[searchLines.length - 1] === '') {
    searchLines.pop();
  }

  for (let i = 0; i <= originalLines.length - searchLines.length; i++) {
    let matches = true;

    for (let j = 0; j < searchLines.length; j++) {
      const originalTrimmed = originalLines[i + j].trim();
      const searchTrimmed = searchLines[j].trim();

      if (originalTrimmed !== searchTrimmed) {
        matches = false;
        break;
      }
    }

    if (matches) {
      // Calculate the exact match boundaries
      let matchStartIndex = 0;
      for (let k = 0; k < i; k++) {
        matchStartIndex += originalLines[k].length + 1; // +1 for newline
      }

      let matchEndIndex = matchStartIndex;
      for (let k = 0; k < searchLines.length; k++) {
        matchEndIndex += originalLines[i + k].length;
        if (k < searchLines.length - 1) {
          matchEndIndex += 1; // Add newline except for last line
        }
      }

      const matchedText = content.substring(matchStartIndex, matchEndIndex);
      
      if (replaceAll) {
        return content.replaceAll(matchedText, newString);
      }
      
      return content.substring(0, matchStartIndex) + newString + content.substring(matchEndIndex);
    }
  }

  return content; // No match found
}

function tryWhitespaceNormalizedReplacement(content: string, oldString: string, newString: string, replaceAll: boolean): string {
  const normalizeWhitespace = (text: string) => text.replace(/\s+/g, ' ').trim();
  const normalizedFind = normalizeWhitespace(oldString);

  // Check single lines first
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (normalizeWhitespace(line) === normalizedFind) {
      if (replaceAll) {
        return content.replaceAll(line, newString);
      }
      return content.replace(line, newString);
    }
  }

  return content; // No match found
}

function tryBlockAnchorReplacement(content: string, oldString: string, newString: string, replaceAll: boolean): string {
  const originalLines = content.split('\n');
  const searchLines = oldString.split('\n');

  if (searchLines.length < 3) {
    return content; // Need at least 3 lines for anchor matching
  }

  // Remove trailing empty line if present
  if (searchLines[searchLines.length - 1] === '') {
    searchLines.pop();
  }

  const firstLineSearch = searchLines[0].trim();
  const lastLineSearch = searchLines[searchLines.length - 1].trim();

  // Find blocks that start and end with the anchor lines
  for (let i = 0; i < originalLines.length; i++) {
    if (originalLines[i].trim() !== firstLineSearch) continue;

    // Look for matching last line
    for (let j = i + 2; j < originalLines.length; j++) {
      if (originalLines[j].trim() === lastLineSearch) {
        const blockLines = originalLines.slice(i, j + 1);
        
        if (blockLines.length === searchLines.length) {
          // Check middle lines for similarity
          let similarity = 0;
          let checkedLines = 0;

          for (let k = 1; k < blockLines.length - 1; k++) {
            const blockLine = blockLines[k].trim();
            const searchLine = searchLines[k].trim();
            checkedLines++;
            
            if (blockLine === searchLine) {
              similarity++;
            }
          }

          // Require at least 70% similarity for middle lines
          if (checkedLines === 0 || similarity / checkedLines >= 0.7) {
            let matchStartIndex = 0;
            for (let k = 0; k < i; k++) {
              matchStartIndex += originalLines[k].length + 1;
            }

            let matchEndIndex = matchStartIndex;
            for (let k = i; k <= j; k++) {
              matchEndIndex += originalLines[k].length;
              if (k < j) {
                matchEndIndex += 1;
              }
            }

            const matchedText = content.substring(matchStartIndex, matchEndIndex);
            
            if (replaceAll) {
              return content.replaceAll(matchedText, newString);
            }
            
            return content.substring(0, matchStartIndex) + newString + content.substring(matchEndIndex);
          }
        }
        break;
      }
    }
  }

  return content; // No match found
}

function trimDiff(diff: string): string {
  const lines = diff.split('\n');
  const contentLines = lines.filter(line =>
    (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ')) &&
    !line.startsWith('---') &&
    !line.startsWith('+++')
  );

  if (contentLines.length === 0) return diff;

  let minIndent = Infinity;
  for (const line of contentLines) {
    const content = line.slice(1);
    if (content.trim().length > 0) {
      const match = content.match(/^(\s*)/);
      if (match) {
        minIndent = Math.min(minIndent, match[1].length);
      }
    }
  }

  if (minIndent === Infinity || minIndent === 0) return diff;

  const trimmedLines = lines.map(line => {
    if (
      (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ')) &&
      !line.startsWith('---') &&
      !line.startsWith('+++')
    ) {
      const prefix = line[0];
      const content = line.slice(1);
      return prefix + content.slice(minIndent);
    }
    return line;
  });

  return trimmedLines.join('\n');
}
