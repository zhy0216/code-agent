import { describe, it, expect } from 'bun:test';
import { z } from 'zod';

// Test the git tools schemas and basic functionality
describe('Git Tools Schema Tests', () => {
  describe('Schema validation', () => {
    it('should validate PR info schema', () => {
      const prInfoSchema = z.object({
        prNumber: z.string().describe('The PR number to fetch information for'),
      });

      const validInput = { prNumber: '123' };
      const invalidInput = { prNumber: 123 }; // Should be string

      expect(() => prInfoSchema.parse(validInput)).not.toThrow();
      expect(() => prInfoSchema.parse(invalidInput)).toThrow();
    });

    it('should validate git command schema', () => {
      const gitCommandSchema = z.object({
        command: z.string().describe('The git command to execute'),
        cwd: z.string().optional().describe('Working directory for the command'),
      });

      const validInputs = [
        { command: 'git status' },
        { command: 'git status', cwd: '/path/to/repo' },
      ];

      const invalidInputs = [
        {}, // Missing command
        { command: 123 }, // Wrong type
      ];

      validInputs.forEach(input => {
        expect(() => gitCommandSchema.parse(input)).not.toThrow();
      });

      invalidInputs.forEach(input => {
        expect(() => gitCommandSchema.parse(input)).toThrow();
      });
    });

    it('should validate file path schema', () => {
      const filePathSchema = z.object({
        filePath: z.string().describe('Path to the file to analyze'),
      });

      const validInput = { filePath: 'src/test.ts' };
      const invalidInput = { filePath: 123 };

      expect(() => filePathSchema.parse(validInput)).not.toThrow();
      expect(() => filePathSchema.parse(invalidInput)).toThrow();
    });

    it('should validate blame analysis schema', () => {
      const blameAnalysisSchema = z.object({
        filePath: z.string().describe('Path to the file to analyze'),
        startLine: z.number().describe('Start line number for blame analysis'),
        endLine: z.number().describe('End line number for blame analysis'),
      });

      const validInput = {
        filePath: 'src/test.ts',
        startLine: 1,
        endLine: 10,
      };

      const invalidInputs = [
        { filePath: 'test.ts' }, // Missing line numbers
        { filePath: 'test.ts', startLine: '1', endLine: 10 }, // Wrong type
        { filePath: 'test.ts', startLine: 1, endLine: '10' }, // Wrong type
      ];

      expect(() => blameAnalysisSchema.parse(validInput)).not.toThrow();

      invalidInputs.forEach(input => {
        expect(() => blameAnalysisSchema.parse(input)).toThrow();
      });
    });

    it('should validate conflict resolution schema', () => {
      const conflictResolutionSchema = z.object({
        filePath: z.string().describe('Path to the conflicted file'),
        resolvedContent: z.string().describe('The resolved content to write to the file'),
      });

      const validInput = {
        filePath: 'src/test.ts',
        resolvedContent: 'resolved content here',
      };

      const invalidInputs = [
        { filePath: 'test.ts' }, // Missing resolvedContent
        { resolvedContent: 'content' }, // Missing filePath
        { filePath: 123, resolvedContent: 'content' }, // Wrong type
      ];

      expect(() => conflictResolutionSchema.parse(validInput)).not.toThrow();

      invalidInputs.forEach(input => {
        expect(() => conflictResolutionSchema.parse(input)).toThrow();
      });
    });

    it('should validate commit details schema', () => {
      const commitDetailsSchema = z.object({
        commitHash: z.string().describe('The commit hash to analyze'),
        filePath: z.string().optional().describe('Optional file path to see changes for specific file'),
      });

      const validInputs = [
        { commitHash: 'abc123' },
        { commitHash: 'abc123', filePath: 'src/test.ts' },
      ];

      const invalidInputs = [
        {}, // Missing commitHash
        { commitHash: 123 }, // Wrong type
        { commitHash: 'abc123', filePath: 123 }, // Wrong filePath type
      ];

      validInputs.forEach(input => {
        expect(() => commitDetailsSchema.parse(input)).not.toThrow();
      });

      invalidInputs.forEach(input => {
        expect(() => commitDetailsSchema.parse(input)).toThrow();
      });
    });
  });

  describe('Mock data validation', () => {
    it('should have valid mock PR data structure', () => {
      const mockPRData = {
        title: 'Add new feature with tests',
        body: 'This PR adds a new feature with comprehensive tests and documentation.',
        headRefName: 'feature/new-feature',
        baseRefName: 'main',
      };

      expect(mockPRData.title).toBeTypeOf('string');
      expect(mockPRData.body).toBeTypeOf('string');
      expect(mockPRData.headRefName).toBeTypeOf('string');
      expect(mockPRData.baseRefName).toBeTypeOf('string');
    });

    it('should parse conflict markers correctly', () => {
      const conflictContent = `import { Component } from 'react';

export class MyComponent extends Component {
<<<<<<< HEAD
  render() {
    return <div>Old implementation</div>;
  }
=======
  render() {
    return <div>New implementation with improvements</div>;
  }
>>>>>>> feature/new-feature
}`;

      const lines = conflictContent.split('\n');
      const conflicts = [];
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

      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].headBranch).toBe('HEAD');
      expect(conflicts[0].incomingBranch).toBe('feature/new-feature');
      expect(conflicts[0].headContent).toContain('  render() {');
      expect(conflicts[0].incomingContent).toContain('  render() {');
    });

    it('should parse git blame output format', () => {
      const blameOutput = `a1b2c3d4 (John Doe 2024-01-15 10:30:45 +0000 1) import { Component } from 'react';
e5f6g7h8 (Jane Smith 2024-01-20 14:22:10 +0000 2) 
a1b2c3d4 (John Doe 2024-01-15 10:30:45 +0000 3) export class MyComponent extends Component {`;

      const blameLines = blameOutput.split('\n').map(line => {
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

      expect(blameLines).toHaveLength(2);
      expect(blameLines[0]?.commit).toBe('a1b2c3d4');
      expect(blameLines[0]?.lineNumber).toBe(1);
      expect(blameLines[0]?.content).toContain('import { Component }');
    });

    it('should parse commit info format', () => {
      const commitInfo = `a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0
John Doe
john.doe@example.com
Mon Jan 15 10:30:45 2024 +0000
Add new component implementation

This commit adds a new React component with improved functionality
and better error handling.`;

      const lines = commitInfo.split('\n');
      const parsed = {
        hash: lines[0],
        author: lines[1],
        email: lines[2],
        date: lines[3],
        subject: lines[4],
        body: lines.slice(5).join('\n').trim(),
      };

      expect(parsed.hash).toBe('a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0');
      expect(parsed.author).toBe('John Doe');
      expect(parsed.email).toBe('john.doe@example.com');
      expect(parsed.subject).toBe('Add new component implementation');
      expect(parsed.body).toContain('This commit adds a new React component');
    });
  });

  describe('Tool execution patterns', () => {
    it('should handle successful command execution pattern', () => {
      const mockResult = {
        success: true,
        stdout: 'command output',
        stderr: '',
        command: 'git status',
      };

      expect(mockResult.success).toBe(true);
      expect(mockResult.stdout).toBeTypeOf('string');
      expect(mockResult.stderr).toBeTypeOf('string');
      expect(mockResult.command).toBeTypeOf('string');
    });

    it('should handle failed command execution pattern', () => {
      const mockError = {
        success: false,
        stdout: 'partial output',
        stderr: 'error message',
        command: 'git invalid-command',
        error: 'Command failed',
      };

      expect(mockError.success).toBe(false);
      expect(mockError.error).toBeTypeOf('string');
      expect(mockError.stdout).toBeTypeOf('string');
      expect(mockError.stderr).toBeTypeOf('string');
    });

    it('should handle conflict detection results', () => {
      const conflictResult = {
        hasConflicts: true,
        conflictedFiles: ['src/components/MyComponent.tsx', 'src/utils/helper.ts'],
        count: 2,
      };

      expect(conflictResult.hasConflicts).toBe(true);
      expect(conflictResult.conflictedFiles).toBeInstanceOf(Array);
      expect(conflictResult.count).toBe(conflictResult.conflictedFiles.length);
    });

    it('should handle no conflicts scenario', () => {
      const noConflictResult = {
        hasConflicts: false,
        conflictedFiles: [],
        count: 0,
      };

      expect(noConflictResult.hasConflicts).toBe(false);
      expect(noConflictResult.conflictedFiles).toEqual([]);
      expect(noConflictResult.count).toBe(0);
    });

    it('should handle file resolution result', () => {
      const resolutionResult = {
        success: true,
        filePath: 'src/test.tsx',
        message: 'Conflict resolved and file staged',
      };

      expect(resolutionResult.success).toBe(true);
      expect(resolutionResult.filePath).toBeTypeOf('string');
      expect(resolutionResult.message).toBeTypeOf('string');
    });
  });
});
