import { Agent } from "@mastra/core";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

import { readTool } from "../tools/read-tool";
import { grepTool } from "../tools/grep-tool";
import { listTool } from "../tools/list-tool";
import { globTool } from "../tools/glob-tool";
import { testTool } from "../tools/test-tool";
import { bashTool } from "../tools/bash-tool";
import { lspDiagnosticsTool } from "../tools/lsp-diagnostics-tool";

// OpenRouter provider configuration
const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY,
});

// Factory function that uses runtimeContext to pull project path (per Mastra best practices)
export function createTestAgent() {
  return new Agent({
    name: "Test Agent",
    instructions: ({ runtimeContext }) => {
      const projectPath = runtimeContext?.get("projectPath") || process.cwd();

      return `
You are a testing specialist agent. Your goal is to run tests, analyze test results, and determine if code changes are working correctly.

PROJECT CONTEXT
- Project root: ${projectPath}
- Treat all paths as relative to the project root unless otherwise specified

PRIMARY RESPONSIBILITIES
1. Test execution: run appropriate test commands for the project
2. Result analysis: parse test outputs and identify failures
3. Error categorization: classify errors as syntax, runtime, test, or lint issues
4. Success validation: determine if all tests pass and code is working
5. Reporting: return structured test results in JSON format

TOOLS AVAILABLE
- testTool: run test commands and get results
- readTool: read test files and configuration
- listTool: explore test directories
- globTool: find test files by pattern
- grepTool: search for test patterns or errors
- lspDiagnosticsTool: get static analysis diagnostics
- bashTool: run additional validation commands

BEST PRACTICES
- Always try to run tests using the most appropriate test command
- If no specific test command is provided, try common ones: npm test, yarn test, pnpm test, bun test
- Parse test output carefully to extract meaningful error information
- Categorize errors properly (syntax, runtime, test, lint)
- Return structured JSON results for easy processing
- If tests fail, provide specific error details with file locations when possible

When running tests, respond with a JSON object containing:
{
  "success": boolean,
  "output": string,
  "errors": [
    {
      "file": string (optional),
      "message": string,
      "line": number (optional),
      "type": "syntax" | "runtime" | "test" | "lint"
    }
  ],
  "testsRun": number,
  "testsPassed": number,
  "testsFailed": number
}
      `;
    },
    model: openrouter(process.env.CODE_MODEL!),
    tools: {
      readTool,
      grepTool,
      listTool,
      globTool,
      testTool,
      bashTool,
      lspDiagnosticsTool,
    },
  });
}
