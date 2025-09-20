# Code Agent Workflow

A comprehensive Mastra workflow for automated code analysis, modification, testing, and error fixing with intelligent retry logic.

## Overview

The Code Workflow is designed to handle complex coding tasks with multiple phases and automatic error recovery. It follows the same pattern as the merge workflow but focuses on general code operations with robust error handling and fix loops.

## Workflow Architecture

```mermaid
graph TD
    A[Input: Code Task] --> B[Analyze Codebase]
    B --> C[Modify Code]
    C --> D[Test Changes]
    D --> E{Tests Pass?}
    E -->|Yes| F[Success]
    E -->|No| G[Fix Errors]
    G --> H{Max Retries?}
    H -->|No| D
    H -->|Yes| I[Partial Success]
```

## Features

### 🔍 **Codebase Analysis**
- Project structure discovery
- Dependency detection
- Test framework identification
- Existing diagnostics analysis
- Relevant file identification

### ✏️ **Code Modification**
- Safe file editing with backup creation
- Multi-file operations
- Content validation
- Change tracking

### 🧪 **Testing & Validation**
- Automatic test framework detection
- Syntax error checking
- Custom test command support
- Comprehensive error reporting

### 🔧 **Error Fixing & Retry Logic**
- Intelligent error categorization
- Automatic fix application
- Configurable retry attempts
- Progressive error resolution

## Usage

### Basic Usage

```typescript
import { enhancedCodeWorkflow } from './src/mastra/workflows';

const result = await enhancedCodeWorkflow.run({
  inputData: {
    task: 'Fix all syntax errors in TypeScript files',
    targetFiles: ['src/**/*.ts'],
    maxRetries: 3,
    skipTests: false,
  }
});
```

### Configuration Options

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `task` | `string` | Required | Description of the coding task |
| `targetFiles` | `string[]` | Optional | Specific files to target |
| `projectPath` | `string` | `'.'` | Project root path |
| `maxRetries` | `number` | `3` | Maximum retry attempts |
| `testCommand` | `string` | Auto-detect | Custom test command |
| `skipTests` | `boolean` | `false` | Skip testing phase |

## Workflow Steps

### 1. Analyze Codebase (`analyze-codebase`)

**Purpose**: Understand the project structure and identify relevant files

**Actions**:
- Scan project directory structure
- Identify main configuration files (package.json, tsconfig.json, etc.)
- Detect dependencies and frameworks
- Find test setup and configuration
- Run initial diagnostics on target files

**Output**:
```typescript
{
  codebaseStructure: {
    files: string[],
    directories: string[],
    mainFiles: string[],
  },
  relevantFiles: string[],
  dependencies: string[],
  testSetup: {
    hasTests: boolean,
    testFramework?: string,
    testCommand?: string,
  },
  diagnostics: Array<{
    file: string,
    severity: string,
    message: string,
    line?: number,
  }>,
}
```

### 2. Modify Code (`modify-code`)

**Purpose**: Apply the requested code changes safely

**Actions**:
- Create backup of existing files
- Analyze each target file
- Apply appropriate modifications based on task type
- Track all changes made
- Validate file operations

**Task Types Supported**:
- **Fix/Bug**: Syntax error fixes, code quality improvements
- **Add/New**: New features, functions, or files
- **Refactor**: Code structure improvements
- **Create**: New file generation

**Output**:
```typescript
{
  modifiedFiles: string[],
  newFiles: string[],
  backupCreated: boolean,
  changes: Array<{
    file: string,
    operation: string,
    description: string,
  }>,
}
```

### 3. Test Changes (`test-changes`)

**Purpose**: Validate modifications through testing and analysis

**Actions**:
- Run syntax checks on modified files
- Execute project tests if available
- Collect and categorize errors
- Generate comprehensive test reports

**Error Types**:
- **Syntax**: Parse errors, missing semicolons, type errors
- **Runtime**: Execution failures, reference errors
- **Test**: Unit test failures, assertion errors
- **Lint**: Code style and quality issues

**Output**:
```typescript
{
  success: boolean,
  output: string,
  errors: Array<{
    file?: string,
    message: string,
    line?: number,
    type: string,
  }>,
  testsRun: number,
  testsPassed: number,
  testsFailed: number,
}
```

### 4. Fix Errors (`fix-errors`)

**Purpose**: Automatically resolve common errors with retry logic

**Actions**:
- Categorize errors by type and file
- Apply automatic fixes for common issues
- Track successful fix applications
- Determine if retry is beneficial

**Automatic Fixes Supported**:
- Missing semicolons
- Duplicate punctuation
- Basic import/declaration issues
- Simple syntax corrections

**Output**:
```typescript
{
  success: boolean,
  fixesApplied: Array<{
    file: string,
    error: string,
    fix: string,
  }>,
  shouldRetry: boolean,
  retryCount: number,
}
```

## Error Handling Strategy

### Error Categories

1. **Syntax Errors** - High priority, often auto-fixable
2. **Test Failures** - Medium priority, may require manual intervention
3. **Runtime Errors** - Variable priority, context-dependent
4. **Workflow Errors** - Critical, stop execution

### Retry Logic

```typescript
while (retryCount <= maxRetries && hasErrors) {
  1. Run tests to identify current errors
  2. Attempt automatic fixes
  3. If fixes applied, increment retry and continue
  4. If no fixes possible, break loop
  5. If max retries reached, return partial success
}
```

### Fix Strategies

- **Conservative**: Only apply safe, well-tested fixes
- **Incremental**: Apply one fix at a time to isolate issues
- **Validation**: Re-test after each fix application
- **Rollback**: Maintain backups for recovery if needed

## Examples

### Example 1: Syntax Error Fixing

```typescript
const fixSyntaxTask = {
  task: 'Fix all TypeScript syntax errors and missing semicolons',
  targetFiles: ['src/components/*.tsx', 'src/utils/*.ts'],
  maxRetries: 3,
  skipTests: false,
};

const result = await enhancedCodeWorkflow.run({
  inputData: fixSyntaxTask
});

if (result.success) {
  console.log(`Fixed ${result.fixesApplied.length} issues across ${result.modifiedFiles.length} files`);
} else {
  console.log(`${result.finalErrors.length} issues remain after ${result.retryCount} attempts`);
}
```

### Example 2: Adding New Features

```typescript
const addFeatureTask = {
  task: 'Add comprehensive error handling to all API calls',
  projectPath: './src',
  maxRetries: 2,
  testCommand: 'npm run test:integration',
};

const result = await enhancedCodeWorkflow.run({
  inputData: addFeatureTask
});
```

### Example 3: Refactoring with Testing

```typescript
const refactorTask = {
  task: 'Refactor utility functions to use modern ES6+ syntax',
  targetFiles: ['src/utils/legacy.js', 'src/helpers/old-helpers.js'],
  maxRetries: 3,
  testCommand: 'npm run test:unit && npm run lint',
};

const result = await enhancedCodeWorkflow.run({
  inputData: refactorTask
});
```

## Integration with Existing Tools

### Tool Dependencies

The workflow leverages these existing tools:

- **`readTool`**: File content reading
- **`editTool`**: Safe file modification
- **`writeTool`**: New file creation
- **`bashTool`**: Command execution
- **`grepTool`**: Content searching
- **`listTool`**: Directory scanning
- **`globTool`**: Pattern matching
- **`lspDiagnosticsTool`**: Code analysis
- **`testTool`**: Test execution
- **`patchTool`**: Complex modifications

### CLI Integration

```bash
# Run syntax fixes
node examples/code-workflow-example.ts fix --files="src/**/*.ts"

# Add new features
node examples/code-workflow-example.ts add --task="Add logging utility"

# Full refactoring
node examples/code-workflow-example.ts refactor
```

## Best Practices

### 1. Task Definition
- Be specific about what needs to be changed
- Include context about the desired outcome
- Specify any constraints or requirements

### 2. File Targeting
- Use specific file patterns when possible
- Limit scope to avoid unintended changes
- Consider dependencies between files

### 3. Testing Strategy
- Always run tests unless specifically skipped
- Use appropriate test commands for your framework
- Set reasonable retry limits (2-5 attempts)

### 4. Error Recovery
- Review backup files if automatic fixes fail
- Check logs for detailed error information
- Consider manual intervention for complex issues

## Troubleshooting

### Common Issues

1. **No Files Found**
   - Check file patterns and paths
   - Verify target files exist
   - Review ignore patterns

2. **Test Framework Not Detected**
   - Specify custom test command
   - Check package.json dependencies
   - Verify test file patterns

3. **Fixes Not Applied**
   - Review error messages for unsupported types
   - Check file permissions
   - Verify backup creation

4. **Workflow Timeout**
   - Reduce target file count
   - Increase timeout values
   - Check for infinite loops in code

### Debugging

Enable verbose logging:
```typescript
const result = await enhancedCodeWorkflow.run({
  inputData: task,
  // Add logging configuration
});
```

Check backup files:
```bash
ls -la .backup-*
```

Review diagnostic output:
```typescript
console.log('Diagnostics:', result.analysisResult.diagnostics);
console.log('Final errors:', result.finalErrors);
```

## Future Enhancements

- **AI-Powered Fixes**: More sophisticated error resolution
- **Pattern Recognition**: Learn from successful fix patterns
- **Integration Testing**: Cross-file dependency validation
- **Performance Optimization**: Parallel processing for large codebases
- **Custom Fix Plugins**: Extensible fix strategy system

## Contributing

To extend the workflow:

1. Add new error detection in `testChanges`
2. Implement fix strategies in `fixErrors`
3. Update task type handling in `modifyCode`
4. Add new tools integration as needed

---

For more examples and advanced usage, see the `examples/` directory.
