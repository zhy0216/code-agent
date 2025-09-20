import { z } from 'zod';
import { createTool } from '@mastra/core/tools';
import * as fs from 'fs/promises';
import * as path from 'path';

interface PatchHunk {
  contextLine: string;
  changes: Array<{
    type: 'keep' | 'remove' | 'add';
    content: string;
  }>;
}

interface PatchOperation {
  type: 'update' | 'add' | 'delete';
  filePath: string;
  hunks?: PatchHunk[];
  content?: string;
}

export const patchTool = createTool({
  id: 'patch-applicator',
  description: `Applies patches and diffs to files in the codebase with precise line-by-line modifications.

This tool supports multiple patch formats:
- Custom patch format with context lines and +/- changes
- File additions, updates, and deletions
- Batch operations across multiple files
- Automatic backup creation before applying patches

Patch Format:
- *** Update File: <filepath> - Updates an existing file
- *** Add File: <filepath> - Creates a new file
- *** Delete File: <filepath> - Removes a file
- @@ <context_line> @@ - Identifies where changes should be applied
- Lines starting with ' ' (space) are kept unchanged
- Lines starting with '-' are removed
- Lines starting with '+' are added

Safety features:
- Validates file existence before updates
- Checks that new files don't already exist
- Creates backups of modified files
- Provides detailed change statistics`,

  inputSchema: z.object({
    patchText: z.string().describe('The complete patch text describing all changes to be made'),
    createBackups: z.boolean().optional().default(true).describe('Create backup files before applying changes'),
    dryRun: z.boolean().optional().default(false).describe('Preview changes without actually applying them'),
  }),

  execute: async (params) => {
    const { patchText, createBackups, dryRun } = params.context;

    if (!patchText || patchText.trim().length === 0) {
      throw new Error('Patch text cannot be empty');
    }

    const cwd = process.cwd();
    const operations = parsePatchText(patchText);
    const changes: Array<{
      type: 'add' | 'update' | 'delete';
      filePath: string;
      oldContent?: string;
      newContent?: string;
    }> = [];

    let output = `🔧 Patch Analysis\n`;
    output += `📋 Found ${operations.length} operations:\n`;

    // Validate and prepare operations
    for (const op of operations) {
      const absolutePath = path.isAbsolute(op.filePath) 
        ? op.filePath 
        : path.resolve(cwd, op.filePath);
      const relativePath = path.relative(cwd, absolutePath);

      if (op.type === 'add') {
        // Check that file doesn't exist
        try {
          await fs.access(absolutePath);
          throw new Error(`File already exists and cannot be added: ${relativePath}`);
        } catch (error: any) {
          if (error.code !== 'ENOENT') {
            throw new Error(`Failed to check file existence: ${error.message}`);
          }
        }

        changes.push({
          type: 'add',
          filePath: absolutePath,
          newContent: op.content || ''
        });

        output += `   + Add: ${relativePath}\n`;
      } 
      else if (op.type === 'delete') {
        // Check that file exists
        try {
          const stats = await fs.stat(absolutePath);
          if (!stats.isFile()) {
            throw new Error(`Path is not a file: ${relativePath}`);
          }
        } catch (error: any) {
          if (error.code === 'ENOENT') {
            throw new Error(`File not found: ${relativePath}`);
          }
          throw error;
        }

        const oldContent = await fs.readFile(absolutePath, 'utf-8');
        changes.push({
          type: 'delete',
          filePath: absolutePath,
          oldContent
        });

        output += `   - Delete: ${relativePath}\n`;
      }
      else if (op.type === 'update') {
        // Check that file exists and read content
        try {
          const stats = await fs.stat(absolutePath);
          if (!stats.isFile()) {
            throw new Error(`Path is not a file: ${relativePath}`);
          }
        } catch (error: any) {
          if (error.code === 'ENOENT') {
            throw new Error(`File not found: ${relativePath}`);
          }
          throw error;
        }

        const oldContent = await fs.readFile(absolutePath, 'utf-8');
        const newContent = applyHunksToContent(oldContent, op.hunks || []);
        
        changes.push({
          type: 'update',
          filePath: absolutePath,
          oldContent,
          newContent
        });

        output += `   ~ Update: ${relativePath} (${op.hunks?.length || 0} hunks)\n`;
      }
    }

    // Calculate statistics
    const stats = {
      filesChanged: changes.length,
      linesAdded: 0,
      linesRemoved: 0,
      filesAdded: changes.filter(c => c.type === 'add').length,
      filesDeleted: changes.filter(c => c.type === 'delete').length,
      filesModified: changes.filter(c => c.type === 'update').length
    };

    for (const change of changes) {
      if (change.type === 'add' && change.newContent) {
        stats.linesAdded += change.newContent.split('\n').length;
      } else if (change.type === 'delete' && change.oldContent) {
        stats.linesRemoved += change.oldContent.split('\n').length;
      } else if (change.type === 'update' && change.oldContent && change.newContent) {
        const oldLines = change.oldContent.split('\n').length;
        const newLines = change.newContent.split('\n').length;
        stats.linesAdded += Math.max(0, newLines - oldLines);
        stats.linesRemoved += Math.max(0, oldLines - newLines);
      }
    }

    output += `\n📊 Statistics:\n`;
    output += `   • Files changed: ${stats.filesChanged}\n`;
    output += `   • Files added: ${stats.filesAdded}\n`;
    output += `   • Files modified: ${stats.filesModified}\n`;
    output += `   • Files deleted: ${stats.filesDeleted}\n`;
    output += `   • Lines added: ${stats.linesAdded}\n`;
    output += `   • Lines removed: ${stats.linesRemoved}\n`;

    if (dryRun) {
      output += `\n🔍 DRY RUN - No changes applied\n`;
      
      // Show preview of changes
      for (const change of changes.slice(0, 3)) {
        const relativePath = path.relative(cwd, change.filePath);
        output += `\n📄 ${change.type.toUpperCase()}: ${relativePath}\n`;
        
        if (change.type === 'add' && change.newContent) {
          const lines = change.newContent.split('\n').slice(0, 10);
          lines.forEach((line, i) => {
            output += `  +${i + 1}: ${line}\n`;
          });
          if (change.newContent.split('\n').length > 10) {
            output += `  ... (${change.newContent.split('\n').length - 10} more lines)\n`;
          }
        } else if (change.type === 'update' && change.oldContent && change.newContent) {
          output += `  (Content would be updated)\n`;
        } else if (change.type === 'delete') {
          output += `  (File would be deleted)\n`;
        }
      }
      
      if (changes.length > 3) {
        output += `\n... and ${changes.length - 3} more files\n`;
      }

      return {
        dryRun: true,
        operations,
        changes,
        stats,
        success: true,
        output
      };
    }

    // Apply changes
    const backupPaths: string[] = [];
    
    try {
      for (const change of changes) {
        const relativePath = path.relative(cwd, change.filePath);
        
        if (change.type === 'add') {
          // Create parent directories if needed
          const dir = path.dirname(change.filePath);
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(change.filePath, change.newContent || '', 'utf-8');
        }
        else if (change.type === 'delete') {
          if (createBackups) {
            const backupPath = `${change.filePath}.backup.${Date.now()}`;
            await fs.copyFile(change.filePath, backupPath);
            backupPaths.push(backupPath);
          }
          await fs.unlink(change.filePath);
        }
        else if (change.type === 'update') {
          if (createBackups) {
            const backupPath = `${change.filePath}.backup.${Date.now()}`;
            await fs.copyFile(change.filePath, backupPath);
            backupPaths.push(backupPath);
          }
          await fs.writeFile(change.filePath, change.newContent || '', 'utf-8');
        }
      }

      output += `\n✅ Patch applied successfully!\n`;
      
      if (backupPaths.length > 0) {
        output += `\n💾 Backups created:\n`;
        backupPaths.forEach(backup => {
          const relativePath = path.relative(cwd, backup);
          output += `   • ${relativePath}\n`;
        });
      }

      return {
        dryRun: false,
        operations,
        changes: changes.map(c => ({ ...c, filePath: path.relative(cwd, c.filePath) })),
        stats,
        backupPaths: backupPaths.map(p => path.relative(cwd, p)),
        success: true,
        output
      };

    } catch (error: any) {
      // Attempt to restore from backups if something went wrong
      for (const backupPath of backupPaths) {
        try {
          const originalPath = backupPath.replace(/\.backup\.\d+$/, '');
          await fs.copyFile(backupPath, originalPath);
        } catch {
          // Ignore backup restoration errors
        }
      }
      
      throw new Error(`Patch application failed: ${error.message}`);
    }
  }
});

function parsePatchText(patchText: string): PatchOperation[] {
  const operations: PatchOperation[] = [];
  const lines = patchText.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (line.startsWith('*** Update File:')) {
      const filePath = line.substring('*** Update File:'.length).trim();
      const hunks: PatchHunk[] = [];
      i++;

      while (i < lines.length && !lines[i].trim().startsWith('***')) {
        if (lines[i].startsWith('@@')) {
          const contextLine = lines[i].substring(2).trim();
          const changes: Array<{ type: 'keep' | 'remove' | 'add'; content: string }> = [];
          i++;

          while (i < lines.length && 
                 !lines[i].startsWith('@@') && 
                 !lines[i].trim().startsWith('***')) {
            const changeLine = lines[i];
            if (changeLine.startsWith(' ')) {
              changes.push({ type: 'keep', content: changeLine.substring(1) });
            } else if (changeLine.startsWith('-')) {
              changes.push({ type: 'remove', content: changeLine.substring(1) });
            } else if (changeLine.startsWith('+')) {
              changes.push({ type: 'add', content: changeLine.substring(1) });
            }
            i++;
          }

          hunks.push({ contextLine, changes });
        } else {
          i++;
        }
      }

      operations.push({ type: 'update', filePath, hunks });
    }
    else if (line.startsWith('*** Add File:')) {
      const filePath = line.substring('*** Add File:'.length).trim();
      let content = '';
      i++;

      while (i < lines.length && !lines[i].trim().startsWith('***')) {
        if (lines[i].startsWith('+')) {
          content += lines[i].substring(1) + '\n';
        }
        i++;
      }

      operations.push({ type: 'add', filePath, content: content.replace(/\n$/, '') });
    }
    else if (line.startsWith('*** Delete File:')) {
      const filePath = line.substring('*** Delete File:'.length).trim();
      operations.push({ type: 'delete', filePath });
      i++;
    }
    else {
      i++;
    }
  }

  return operations;
}

function applyHunksToContent(content: string, hunks: PatchHunk[]): string {
  const lines = content.split('\n');
  
  for (const hunk of hunks) {
    const contextIndex = lines.findIndex(line => line.includes(hunk.contextLine));
    if (contextIndex === -1) {
      throw new Error(`Context line not found: "${hunk.contextLine}"`);
    }

    let currentIndex = contextIndex;
    for (const change of hunk.changes) {
      if (change.type === 'keep') {
        currentIndex++;
      } else if (change.type === 'remove') {
        if (currentIndex < lines.length) {
          lines.splice(currentIndex, 1);
        }
      } else if (change.type === 'add') {
        lines.splice(currentIndex, 0, change.content);
        currentIndex++;
      }
    }
  }

  return lines.join('\n');
}
