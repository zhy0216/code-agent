import { mock } from 'bun:test';

// Mock data for git tools testing
export const mockPRData = {
  title: 'Add new feature with tests',
  body: 'This PR adds a new feature with comprehensive tests and documentation.',
  headRefName: 'feature/new-feature',
  baseRefName: 'main',
};

export const mockConflictedFileContent = `import { Component } from 'react';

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

export const mockBlameOutput = `a1b2c3d4 (John Doe 2024-01-15 10:30:45 +0000 1) import { Component } from 'react';
e5f6g7h8 (Jane Smith 2024-01-20 14:22:10 +0000 2) 
a1b2c3d4 (John Doe 2024-01-15 10:30:45 +0000 3) export class MyComponent extends Component {
i9j0k1l2 (Bob Johnson 2024-02-01 09:15:30 +0000 4)   render() {
i9j0k1l2 (Bob Johnson 2024-02-01 09:15:30 +0000 5)     return <div>Implementation</div>;
a1b2c3d4 (John Doe 2024-01-15 10:30:45 +0000 6)   }
a1b2c3d4 (John Doe 2024-01-15 10:30:45 +0000 7) }`;

export const mockCommitInfo = `a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0
John Doe
john.doe@example.com
Mon Jan 15 10:30:45 2024 +0000
Add new component implementation

This commit adds a new React component with improved functionality
and better error handling.`;

export const mockGitStatusConflicts = `UU src/components/MyComponent.tsx
UU src/utils/helper.ts`;

export const mockGitDiff = `diff --git a/src/components/MyComponent.tsx b/src/components/MyComponent.tsx
index 1234567..abcdefg 100644
--- a/src/components/MyComponent.tsx
+++ b/src/components/MyComponent.tsx
@@ -1,5 +1,7 @@
 import { Component } from 'react';
 
 export class MyComponent extends Component {
-  render() {
-    return <div>Old implementation</div>;
+  render() {
+    return <div>New implementation with improvements</div>;
   }
 }`;

// Helper function to create mock exec results
export function createMockExecResult(stdout: string, stderr: string = '') {
  return Promise.resolve({ stdout, stderr });
}

// Helper function to create mock exec error
export function createMockExecError(message: string, stdout: string = '', stderr: string = '') {
  const error = new Error(message) as any;
  error.stdout = stdout;
  error.stderr = stderr;
  return Promise.reject(error);
}

// Mock file system operations
export const mockFs = {
  readFile: mock(() => Promise.resolve(mockConflictedFileContent)),
  writeFile: mock(() => Promise.resolve()),
};

// Helper to create tool context
export function createToolContext<T>(input: T) {
  return { 
    context: input,
    runtimeContext: {
      agentId: 'test-agent',
      runId: 'test-run',
      stepId: 'test-step'
    }
  };
}
