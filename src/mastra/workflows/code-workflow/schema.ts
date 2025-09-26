import z from "zod";

export const codeTaskSchema = z.object({
  task: z.string().describe('Description of the coding task to perform'),
  targetFiles: z.array(z.string()).optional().describe('Specific files to target (optional)'),
  projectPath: z.string().optional().describe('Project root path (defaults to current directory)'),
  maxRetries: z.number().default(3).describe('Maximum number of fix attempts'),
  testCommand: z.string().optional().describe('Custom test command to run'),
  skipTests: z.boolean().default(false).describe('Skip testing step'),
});

// Schema for analysis results
export const analysisResultSchema = z.object({
  codebaseStructure: z.object({
    files: z.array(z.string()),
    directories: z.array(z.string()),
    mainFiles: z.array(z.string()),
  }),
  relevantFiles: z.array(z.string()),
  dependencies: z.array(z.string()),
  testSetup: z.object({
    hasTests: z.boolean(),
    testFramework: z.string().optional(),
    testCommand: z.string().optional(),
  }),
  diagnostics: z.array(z.object({
    file: z.string(),
    severity: z.string(),
    message: z.string(),
    line: z.number().optional(),
  })),
});

// Schema for modification results
export const modificationResultSchema = z.object({
  modifiedFiles: z.array(z.string()),
  newFiles: z.array(z.string()),
  backupCreated: z.boolean(),
  changes: z.array(z.object({
    file: z.string(),
    operation: z.string(),
    description: z.string(),
  })),
});

// Schema for test results
export const testResultSchema = z.object({
  success: z.boolean(),
  output: z.string(),
  errors: z.array(z.object({
    file: z.string().optional(),
    message: z.string(),
    line: z.number().optional(),
    type: z.string(), // 'syntax', 'runtime', 'test', 'lint'
  })),
  testsRun: z.number(),
  testsPassed: z.number(),
  testsFailed: z.number(),
});
