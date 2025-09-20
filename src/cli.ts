#!/usr/bin/env bun

import { parseArgs } from "util";
import { existsSync, statSync } from "fs";
import { resolve } from "path";
import { mastra } from "./mastra";

// Parse command line arguments
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    help: {
      type: "boolean",
      short: "h",
      default: false,
    },
    task: {
      type: "string",
      short: "t",
    },
    model: {
      type: "string",
      short: "m",
    },
  },
  allowPositionals: true,
});

function showHelp() {
  console.log(`
Code Agent CLI - Intelligent code analysis and modification tool

Usage: bun run cli [options] <folder-path> [task]

Arguments:
  folder-path    Path to the folder you want the code agent to work on

Options:
  -h, --help           Show this help message
  -t, --task <task>    Specific task to perform (optional)
  -m, --model <model>  Override the AI model to use

Examples:
  bun run cli ./my-project
  bun run cli ./my-project -t "Add error handling to all API calls"
  bun run cli ./my-project -i
  bun run cli ./my-project -t "Refactor the authentication system" -i

Environment Variables:
  OPENROUTER_API_KEY   Your OpenRouter API key (required)
  CODE_MODEL          AI model to use (default: google/gemini-2.5-flash)
`);
}

async function main() {
  // Show help if requested or no arguments provided
  if (values.help || positionals.length === 0) {
    showHelp();
    process.exit(0);
  }

  // Validate environment variables
  if (!process.env.OPENROUTER_API_KEY) {
    console.error("❌ Error: OPENROUTER_API_KEY environment variable is required");
    console.error("Please set it in your .env file or export it in your shell");
    process.exit(1);
  }

  // Get folder path from arguments
  const folderPath = positionals[0];
  const taskFromArgs = positionals[1] || values.task;

  // Validate folder path
  const absolutePath = resolve(folderPath);
  if (!existsSync(absolutePath)) {
    console.error(`❌ Error: Folder '${folderPath}' does not exist`);
    process.exit(1);
  }

  if (!statSync(absolutePath).isDirectory()) {
    console.error(`❌ Error: '${folderPath}' is not a directory`);
    process.exit(1);
  }

  console.log(`🚀 Starting Code Agent on folder: ${absolutePath}`);
  console.log(`📁 Working directory: ${absolutePath}`);
  
  if (values.model) {
    console.log(`🤖 Using model: ${values.model}`);
    process.env.CODE_MODEL = values.model;
  }

  // Change to the target directory
  // process.chdir(absolutePath); // Temporarily disabled to debug tool issues

  try {
    let initialTask = taskFromArgs;
    
    if (!initialTask) {
      // Default task: analyze the codebase
      initialTask = `Please analyze this codebase located at ${absolutePath}. 
      
      Start by:
      1. Exploring the directory structure to understand the project layout
      2. Identifying the main programming language(s) and frameworks used
      3. Looking for configuration files (package.json, requirements.txt, etc.)
      4. Checking for documentation (README files, docs folders)
      5. Analyzing the code structure and architecture
      6. Identifying any potential issues or areas for improvement
      
      Provide a comprehensive overview of what this project does and its current state.`;
    }

    console.log(`📋 Task: ${initialTask}`);
    console.log("⏳ Processing...\n");

    // Execute the task with the code workflow
    console.log("🔄 Executing code workflow...");
    
    // Prepare workflow input
    const workflowInput = {
      task: initialTask,
      projectPath: absolutePath,
      maxRetries: 3,
      skipTests: false,
    };
    
    // Add timeout to prevent hanging
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Workflow execution timed out after 10 minutes')), 10 * 60 * 1000);
    });
    
    // Get the workflow from Mastra instance
    const workflow = mastra.getWorkflow('codeWorkflow');
    const run = await workflow.createRunAsync();
    
    const result = await Promise.race([
      run.start({ inputData: workflowInput }),
      timeoutPromise
    ]) as {
      status: 'success' | 'failed' | 'suspended';
      result?: {
        success: boolean;
        message: string;
        modifiedFiles: string[];
        newFiles: string[];
        testResults: {
          testsRun: number;
          testsPassed: number;
          testsFailed: number;
        };
        retryCount: number;
        fixesApplied: Array<{
          file: string;
          error: string;
          fix: string;
        }>;
      };
      error?: any;
    };
    console.log("✅ Workflow execution completed");
    
    // Display workflow results
    console.log("🎯 Code Workflow Results:");
    console.log("=" .repeat(50));
    
    if (result.status === 'success' && result.result) {
      const workflowResult = result.result;
      
      if (workflowResult.success) {
        console.log("✅ Task completed successfully!");
        console.log(`📝 Message: ${workflowResult.message}`);
        
        if (workflowResult.modifiedFiles.length > 0) {
          console.log(`\n📄 Modified files (${workflowResult.modifiedFiles.length}):`);
          workflowResult.modifiedFiles.forEach((file: string) => console.log(`  - ${file}`));
        }
        
        if (workflowResult.newFiles.length > 0) {
          console.log(`\n📄 New files (${workflowResult.newFiles.length}):`);
          workflowResult.newFiles.forEach((file: string) => console.log(`  - ${file}`));
        }
        
        if (workflowResult.testResults.testsRun > 0) {
          console.log(`\n🧪 Test Results:`);
          console.log(`  - Tests run: ${workflowResult.testResults.testsRun}`);
          console.log(`  - Tests passed: ${workflowResult.testResults.testsPassed}`);
          console.log(`  - Tests failed: ${workflowResult.testResults.testsFailed}`);
        }
        
        if (workflowResult.fixesApplied.length > 0) {
          console.log(`\n🔧 Fixes applied (${workflowResult.fixesApplied.length}):`);
          workflowResult.fixesApplied.forEach((fix: { file: string; error: string; fix: string }) => {
            console.log(`  - ${fix.file}: ${fix.fix}`);
          });
        }
      } else {
        console.log("⚠️ Task completed with issues:");
        console.log(`📝 Message: ${workflowResult.message}`);
        
        if (workflowResult.retryCount > 0) {
          console.log(`🔄 Retry attempts made: ${workflowResult.retryCount}`);
        }
      }
    } else if (result.status === 'failed') {
      console.log("❌ Workflow execution failed:");
      console.log(`📝 Error: ${result.error || 'Unknown error'}`);
    } else if (result.status === 'suspended') {
      console.log("⏸️ Workflow execution suspended:");
      console.log("The workflow is waiting for manual intervention or additional input.");
    }
    
    console.log("=" .repeat(50));

  } catch (error) {
    console.error("❌ Error running code workflow:", error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Shutting down gracefully...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n👋 Shutting down gracefully...');
  process.exit(0);
});

// Run the CLI
main().catch((error) => {
  console.error("❌ Unexpected error:", error);
  process.exit(1);
});
