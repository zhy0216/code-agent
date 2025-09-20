import { z } from "zod";
import { createTool } from "@mastra/core/tools";
import { simpleGit } from "simple-git";
import { join } from "path";

export const gitTool = createTool({
  id: "git_tool",
  description: "Perform Git operations - status, add, commit, push, pull, branch management, and more",
  inputSchema: z.object({
    action: z.enum([
      "status",
      "add",
      "commit",
      "push",
      "pull",
      "branch",
      "checkout",
      "log",
      "diff",
      "clone",
      "init",
      "remote",
      "stash",
      "reset",
      "merge",
      "tag"
    ]),
    repoPath: z.string().optional().describe("Path to the git repository (defaults to current working directory)"),
    files: z.array(z.string()).optional().describe("Files to add (for add action)"),
    message: z.string().optional().describe("Commit message (for commit action)"),
    branchName: z.string().optional().describe("Branch name (for branch/checkout actions)"),
    remoteName: z.string().optional().describe("Remote name (for remote operations)"),
    remoteUrl: z.string().optional().describe("Remote URL (for remote add)"),
    url: z.string().optional().describe("Repository URL (for clone action)"),
    destinationPath: z.string().optional().describe("Destination path (for clone action)"),
    maxCount: z.number().optional().describe("Maximum number of log entries to return"),
    tagName: z.string().optional().describe("Tag name (for tag operations)"),
    stashMessage: z.string().optional().describe("Stash message (for stash operations)"),
    resetMode: z.enum(["soft", "mixed", "hard"]).optional().describe("Reset mode"),
    createBranch: z.boolean().optional().describe("Create new branch when checking out"),
    force: z.boolean().optional().describe("Force operation (use with caution)"),
  }),
  execute: async (params: any) => {
    const {
      action,
      repoPath,
      files,
      message,
      branchName,
      remoteName,
      remoteUrl,
      url,
      destinationPath,
      maxCount,
      tagName,
      stashMessage,
      resetMode,
      createBranch,
      force,
    } = params;

    try {
      // Initialize simple-git with the specified repository path
      const workingDir = repoPath || process.cwd();
      const git = simpleGit(workingDir);

      switch (action) {
        case "status":
          const status = await git.status();
          return {
            success: true,
            status,
            message: `Git status for ${workingDir}`,
          };

        case "add":
          if (!files || files.length === 0) {
            throw new Error("Files array is required for add action");
          }
          await git.add(files);
          return {
            success: true,
            addedFiles: files,
            message: `Added ${files.length} file(s) to staging`,
          };

        case "commit":
          if (!message) {
            throw new Error("Commit message is required for commit action");
          }
          const commitResult = await git.commit(message);
          return {
            success: true,
            commit: commitResult,
            message: `Committed with message: "${message}"`,
          };

        case "push":
          const remoteToPush = remoteName || "origin";
          const pushResult = await git.push(remoteToPush);
          return {
            success: true,
            pushResult,
            message: `Pushed to ${remoteToPush}`,
          };

        case "pull":
          const remoteToPull = remoteName || "origin";
          const pullResult = await git.pull(remoteToPull);
          return {
            success: true,
            pullResult,
            message: `Pulled from ${remoteToPull}`,
          };

        case "branch":
          if (branchName) {
            // Create new branch
            await git.checkoutLocalBranch(branchName);
            return {
              success: true,
              branchName,
              message: `Created new branch: ${branchName}`,
            };
          } else {
            // List branches
            const branches = await git.branch();
            return {
              success: true,
              branches: branches.all,
              currentBranch: branches.current,
              message: `Listed ${branches.all.length} branches`,
            };
          }

        case "checkout":
          if (!branchName) {
            throw new Error("Branch name is required for checkout action");
          }
          if (createBranch) {
            await git.checkoutLocalBranch(branchName);
          } else {
            await git.checkout(branchName);
          }
          return {
            success: true,
            branchName,
            message: `Checked out ${createBranch ? 'new ' : ''}branch: ${branchName}`,
          };

        case "log":
          const logOptions: any = {};
          if (maxCount) logOptions.maxCount = maxCount;
          
          const logResult = await git.log(logOptions);
          return {
            success: true,
            commits: logResult.all,
            totalCount: logResult.total,
            message: `Retrieved ${logResult.all.length} commit(s)`,
          };

        case "diff":
          const diffResult = await git.diff();
          return {
            success: true,
            diff: diffResult,
            message: "Retrieved git diff",
          };

        case "clone":
          if (!url) {
            throw new Error("Repository URL is required for clone action");
          }
          const clonePath = destinationPath || url.split('/').pop()?.replace('.git', '');
          await git.clone(url, clonePath);
          return {
            success: true,
            clonedTo: clonePath,
            message: `Cloned repository to ${clonePath}`,
          };

        case "init":
          await git.init();
          return {
            success: true,
            message: `Initialized git repository in ${workingDir}`,
          };

        case "remote":
          if (remoteName && remoteUrl) {
            // Add remote
            await git.addRemote(remoteName, remoteUrl);
            return {
              success: true,
              remoteName,
              remoteUrl,
              message: `Added remote ${remoteName}: ${remoteUrl}`,
            };
          } else {
            // List remotes
            const remotes = await git.getRemotes(true);
            return {
              success: true,
              remotes,
              message: `Listed ${remotes.length} remote(s)`,
            };
          }

        case "stash":
          if (stashMessage) {
            // Stash with message
            await git.stash(['push', '-m', stashMessage]);
            return {
              success: true,
              message: `Stashed changes with message: "${stashMessage}"`,
            };
          } else {
            // List stashes
            const stashList = await git.stashList();
            return {
              success: true,
              stashes: stashList.all,
              message: `Listed ${stashList.all.length} stash(es)`,
            };
          }

        case "reset":
          const mode = resetMode || "mixed";
          const resetOptions = [`--${mode}`];
          if (branchName) resetOptions.push(branchName);
          
          await git.reset(resetOptions);
          return {
            success: true,
            resetMode: mode,
            message: `Reset repository (${mode} mode)`,
          };

        case "merge":
          if (!branchName) {
            throw new Error("Branch name is required for merge action");
          }
          const mergeResult = await git.merge([branchName]);
          return {
            success: true,
            mergeResult,
            message: `Merged branch: ${branchName}`,
          };

        case "tag":
          if (tagName) {
            // Create tag
            await git.addTag(tagName);
            return {
              success: true,
              tagName,
              message: `Created tag: ${tagName}`,
            };
          } else {
            // List tags
            const tags = await git.tags();
            return {
              success: true,
              tags: tags.all,
              message: `Listed ${tags.all.length} tag(s)`,
            };
          }

        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        message: `Failed to ${action}`,
      };
    }
  },
});

// Individual specialized git tools for common operations
export const gitStatusTool = createTool({
  id: "git_status",
  description: "Get the current git status of a repository",
  inputSchema: z.object({
    repoPath: z.string().optional().describe("Path to the git repository"),
  }),
  execute: async (params: any) => {
    const { repoPath } = params;
    try {
      const git = simpleGit(repoPath || process.cwd());
      const status = await git.status();
      
      return {
        success: true,
        status: {
          current: status.current,
          tracking: status.tracking,
          ahead: status.ahead,
          behind: status.behind,
          staged: status.staged,
          modified: status.modified,
          not_added: status.not_added,
          deleted: status.deleted,
          renamed: status.renamed,
          conflicted: status.conflicted,
        },
        summary: {
          hasChanges: !status.isClean(),
          stagedFiles: status.staged.length,
          modifiedFiles: status.modified.length,
          untrackedFiles: status.not_added.length,
        },
        message: "Retrieved git status successfully",
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        message: "Failed to get git status",
      };
    }
  },
});

export const gitCommitTool = createTool({
  id: "git_commit",
  description: "Stage files and commit changes with a message",
  inputSchema: z.object({
    repoPath: z.string().optional().describe("Path to the git repository"),
    files: z.array(z.string()).optional().describe("Files to stage (if empty, commits already staged files)"),
    message: z.string().describe("Commit message"),
    addAll: z.boolean().optional().describe("Add all modified files before committing"),
  }),
  execute: async (params: any) => {
    const { repoPath, files, message, addAll } = params;
    
    if (!message) {
      return {
        success: false,
        error: "Commit message is required",
        message: "Failed to commit",
      };
    }

    try {
      const git = simpleGit(repoPath || process.cwd());
      
      // Add files if specified
      if (addAll) {
        await git.add('.');
      } else if (files && files.length > 0) {
        await git.add(files);
      }
      
      // Check if there are staged changes
      const status = await git.status();
      if (status.staged.length === 0) {
        return {
          success: false,
          error: "No staged changes to commit",
          message: "Nothing to commit",
        };
      }
      
      const commitResult = await git.commit(message);
      
      return {
        success: true,
        commit: {
          hash: commitResult.commit,
          summary: commitResult.summary,
          message: message,
          filesChanged: status.staged.length,
        },
        message: `Successfully committed ${status.staged.length} file(s)`,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        message: "Failed to commit changes",
      };
    }
  },
});
