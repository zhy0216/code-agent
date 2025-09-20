#!/usr/bin/env bun

import { parseArgs } from "util";
import { existsSync, statSync } from "fs";
import { resolve } from "path";
import { codeAgent } from "./mastra/agents/code-agent";

// Parse command line arguments
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    help: {
      type: "boolean",
      short: "h",
      default: false,
    },
    interactive: {
      type: "boolean",
      short: "i",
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
  -i, --interactive    Start interactive mode after initial task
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
  process.chdir(absolutePath);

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

    // Execute the task with the code agent
    const result = await codeAgent.generate(initialTask);
    
    console.log("🎯 Code Agent Response:");
    console.log("=" .repeat(50));
    console.log(result.text);
    console.log("=" .repeat(50));

    // Interactive mode
    if (values.interactive) {
      console.log("\n🔄 Entering interactive mode. Type 'exit' to quit.\n");
      
      const readline = await import("readline");
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      const askQuestion = (question: string): Promise<string> => {
        return new Promise((resolve) => {
          rl.question(question, resolve);
        });
      };

      while (true) {
        try {
          const userInput = await askQuestion("💬 What would you like me to do next? ");
          
          if (userInput.toLowerCase().trim() === 'exit') {
            console.log("👋 Goodbye!");
            break;
          }

          if (userInput.trim() === '') {
            continue;
          }

          console.log("⏳ Processing...\n");
          const interactiveResult = await codeAgent.generate(userInput);
          
          console.log("🎯 Code Agent Response:");
          console.log("-" .repeat(50));
          console.log(interactiveResult.text);
          console.log("-" .repeat(50) + "\n");
          
        } catch (error) {
          console.error("❌ Error:", error);
        }
      }

      rl.close();
    }

  } catch (error) {
    console.error("❌ Error running code agent:", error);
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
