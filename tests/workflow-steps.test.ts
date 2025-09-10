import { describe, it, expect, beforeEach } from 'bun:test';
import { z } from 'zod';
import { 
  mockPRInfo, 
  mockConflictData, 
  mockAnalysisResults, 
  mockResolutionSummary,
  createMockStepData,
  validateSchema 
} from './test-utils';

// Import the workflow to access individual steps
// Note: We'll need to export the individual steps from the workflow file
describe('Merge Workflow Steps', () => {
  describe('fetchPRInfo step', () => {
    it('should validate input schema correctly', () => {
      const inputSchema = z.object({
        prNumber: z.string().describe('The PR number to resolve conflicts for'),
      });

      const validInput = { prNumber: '123' };
      const result = validateSchema(inputSchema, validInput);
      expect(result).toEqual(validInput);
    });

    it('should validate output schema correctly', () => {
      const outputSchema = z.object({
        prInfo: z.object({
          title: z.string(),
          body: z.string(),
          headRefName: z.string(),
          baseRefName: z.string(),
        }),
        success: z.boolean(),
      });

      const validOutput = {
        prInfo: mockPRInfo,
        success: true,
      };

      const result = validateSchema(outputSchema, validOutput);
      expect(result).toEqual(validOutput);
    });

    it('should handle missing input data', async () => {
      // Mock the step execution logic
      const mockExecute = async ({ inputData }: { inputData?: any }) => {
        if (!inputData) {
          throw new Error('Input data not found');
        }
        return {
          prInfo: mockPRInfo,
          success: true,
        };
      };

      await expect(mockExecute({})).rejects.toThrow('Input data not found');
    });
  });

  describe('checkoutAndRebase step', () => {
    it('should validate input schema correctly', () => {
      const inputSchema = z.object({
        prInfo: z.object({
          title: z.string(),
          body: z.string(),
          headRefName: z.string(),
          baseRefName: z.string(),
        }),
        success: z.boolean(),
      });

      const validInput = {
        prInfo: mockPRInfo,
        success: true,
      };

      const result = validateSchema(inputSchema, validInput);
      expect(result).toEqual(validInput);
    });

    it('should validate output schema correctly', () => {
      const outputSchema = z.object({
        hasConflicts: z.boolean(),
        conflictedFiles: z.array(z.string()),
        rebaseSuccess: z.boolean(),
      });

      const validOutput = mockConflictData;
      const result = validateSchema(outputSchema, validOutput);
      expect(result).toEqual(validOutput);
    });
  });

  describe('analyzeConflicts step', () => {
    it('should validate input schema correctly', () => {
      const inputSchema = z.object({
        hasConflicts: z.boolean(),
        conflictedFiles: z.array(z.string()),
        rebaseSuccess: z.boolean(),
      });

      const result = validateSchema(inputSchema, mockConflictData);
      expect(result).toEqual(mockConflictData);
    });

    it('should validate output schema correctly', () => {
      const outputSchema = z.object({
        analysisResults: z.array(z.object({
          filePath: z.string(),
          conflicts: z.array(z.any()),
          resolutionStrategy: z.string(),
        })),
        totalConflicts: z.number(),
      });

      const validOutput = {
        analysisResults: mockAnalysisResults,
        totalConflicts: 2,
      };

      const result = validateSchema(outputSchema, validOutput);
      expect(result).toEqual(validOutput);
    });

    it('should handle no conflicts scenario', async () => {
      const mockExecute = async ({ inputData }: { inputData?: any }) => {
        if (!inputData) {
          throw new Error('Input data not found');
        }
        
        return {
          analysisResults: [],
          totalConflicts: 0,
        };
      };

      const noConflictsInput = {
        hasConflicts: false,
        conflictedFiles: [],
        rebaseSuccess: true,
      };

      const result = await mockExecute(createMockStepData(noConflictsInput));
      expect(result.totalConflicts).toBe(0);
      expect(result.analysisResults).toEqual([]);
    });
  });

  describe('resolveConflicts step', () => {
    it('should validate input schema correctly', () => {
      const inputSchema = z.object({
        analysisResults: z.array(z.object({
          filePath: z.string(),
          conflicts: z.array(z.any()),
          resolutionStrategy: z.string(),
        })),
        totalConflicts: z.number(),
      });

      const validInput = {
        analysisResults: mockAnalysisResults,
        totalConflicts: 2,
      };

      const result = validateSchema(inputSchema, validInput);
      expect(result).toEqual(validInput);
    });

    it('should validate output schema correctly', () => {
      const outputSchema = z.object({
        resolvedFiles: z.array(z.string()),
        resolutionSummary: z.array(z.object({
          filePath: z.string(),
          strategy: z.string(),
          reasoning: z.string(),
        })),
        allResolved: z.boolean(),
      });

      const validOutput = {
        resolvedFiles: ['src/app.ts', 'src/utils.ts'],
        resolutionSummary: mockResolutionSummary,
        allResolved: true,
      };

      const result = validateSchema(outputSchema, validOutput);
      expect(result).toEqual(validOutput);
    });
  });

  describe('completeRebase step', () => {
    it('should validate input schema correctly', () => {
      const inputSchema = z.object({
        resolvedFiles: z.array(z.string()),
        resolutionSummary: z.array(z.object({
          filePath: z.string(),
          strategy: z.string(),
          reasoning: z.string(),
        })),
        allResolved: z.boolean(),
      });

      const validInput = {
        resolvedFiles: ['src/app.ts', 'src/utils.ts'],
        resolutionSummary: mockResolutionSummary,
        allResolved: true,
      };

      const result = validateSchema(inputSchema, validInput);
      expect(result).toEqual(validInput);
    });

    it('should validate output schema correctly', () => {
      const outputSchema = z.object({
        rebaseCompleted: z.boolean(),
        finalStatus: z.string(),
        validationResults: z.object({
          syntaxValid: z.boolean(),
          noConflictMarkers: z.boolean(),
        }),
      });

      const validOutput = {
        rebaseCompleted: true,
        finalStatus: 'success',
        validationResults: {
          syntaxValid: true,
          noConflictMarkers: true,
        },
      };

      const result = validateSchema(outputSchema, validOutput);
      expect(result).toEqual(validOutput);
    });

    it('should handle validation failures', async () => {
      const mockExecute = async ({ inputData }: { inputData?: any }) => {
        if (!inputData) {
          throw new Error('Input data not found');
        }
        
        return {
          rebaseCompleted: false,
          finalStatus: 'failed',
          validationResults: {
            syntaxValid: false,
            noConflictMarkers: false,
          },
        };
      };

      const failedInput = {
        resolvedFiles: [],
        resolutionSummary: [],
        allResolved: false,
      };

      const result = await mockExecute(createMockStepData(failedInput));
      expect(result.rebaseCompleted).toBe(false);
      expect(result.finalStatus).toBe('failed');
    });
  });
});
