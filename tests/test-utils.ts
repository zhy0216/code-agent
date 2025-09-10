import { z } from 'zod';

// Mock PR data for testing
export const mockPRInfo = {
  title: 'Add new feature X',
  body: 'This PR adds feature X with comprehensive tests and documentation',
  headRefName: 'feature/add-feature-x',
  baseRefName: 'main',
};

// Mock conflict data
export const mockConflictData = {
  hasConflicts: true,
  conflictedFiles: ['src/app.ts', 'src/utils.ts'],
  rebaseSuccess: false,
};

export const mockAnalysisResults = [
  {
    filePath: 'src/app.ts',
    conflicts: [
      {
        startLine: 10,
        endLine: 15,
        content: '<<<<<<< HEAD\nold code\n=======\nnew code\n>>>>>>> feature-branch',
      },
    ],
    resolutionStrategy: 'prefer_incoming',
  },
  {
    filePath: 'src/utils.ts',
    conflicts: [
      {
        startLine: 5,
        endLine: 8,
        content: '<<<<<<< HEAD\nutils old\n=======\nutils new\n>>>>>>> feature-branch',
      },
    ],
    resolutionStrategy: 'prefer_current',
  },
];

export const mockResolutionSummary = [
  {
    filePath: 'src/app.ts',
    strategy: 'prefer_incoming',
    reasoning: 'Feature branch contains bug fix',
  },
  {
    filePath: 'src/utils.ts',
    strategy: 'prefer_current',
    reasoning: 'Main branch has more recent refactoring',
  },
];

// Helper function to create mock step input/output
export function createMockStepData<T>(data: T): { inputData: T } {
  return { inputData: data };
}

// Helper to validate schema compliance
export function validateSchema<T>(schema: z.ZodSchema<T>, data: unknown): T {
  return schema.parse(data);
}
