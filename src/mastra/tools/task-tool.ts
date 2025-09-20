import { z } from "zod";
import { createTool } from "@mastra/core/tools";
import { databaseService } from '@ant-colony/database';

export const taskTool = createTool({
  id: "task_tool",
  description: "Manage tasks - create, list, update, and complete tasks within projects",
  inputSchema: z.object({
    action: z.enum(["create", "list", "get", "update", "complete"]),
    projectId: z.string().optional(),
    taskId: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    assigneeId: z.string().optional(),
  }),
  execute: async (params: any) => {
    const { action, projectId, taskId, title, description, priority, assigneeId } = params;
    try {
      switch (action) {
        case "create":
          if (!projectId || !title) {
            throw new Error("Project ID and task title are required for creation");
          }
          
          // Verify project exists
          const project = await databaseService.projects.getById(projectId);
          if (!project) {
            throw new Error(`Project with ID ${projectId} not found`);
          }
          
          const newTask = await databaseService.tasks.create({
            title,
            description: description || "",
            status: "todo",
            priority: priority || "medium",
            assigneeId,
            assigneeType: assigneeId ? "human" : "ai",
            projectId
          });
          
          return { 
            success: true, 
            task: newTask, 
            message: `Created task "${title}" in project ${projectId}` 
          };
        
        case "list":
          if (!projectId) throw new Error("Project ID is required to list tasks");
          
          // Get all tasks for the project
          const tasks = await databaseService.tasks.getByProjectId(projectId);
          
          return { 
            success: true, 
            tasks, 
            message: `Found ${tasks.length} tasks in project ${projectId}` 
          };
        
        case "get":
          if (!taskId) throw new Error("Task ID is required");
          
          const task = await databaseService.tasks.getById(taskId);
          if (!task) {
            throw new Error(`Task with ID ${taskId} not found`);
          }
          
          return { 
            success: true, 
            task, 
            message: `Retrieved task ${taskId}` 
          };
        
        case "update":
          if (!taskId) throw new Error("Task ID is required for update");
          
          const updates: { title?: string; description?: string; status?: 'todo' | 'in_progress' | 'completed' | 'in_review' | 'done' | 'cancelled'; priority?: string; assigneeId?: string; assigneeType?: string } = {};
          if (title) updates.title = title;
          if (description) updates.description = description;
          if (priority) updates.priority = priority;
          if (assigneeId) {
            updates.assigneeId = assigneeId;
            updates.assigneeType = "human";
          }
          
          const updatedTask = await databaseService.tasks.update(taskId, updates);
          
          return { 
            success: true, 
            task: updatedTask, 
            message: `Updated task ${taskId}` 
          };
        
        case "complete":
          if (!taskId) throw new Error("Task ID is required to complete task");
          
          const completedTask = await databaseService.tasks.update(taskId, {
            status: "completed"
          });
          
          return { 
            success: true, 
            task: completedTask, 
            message: `Completed task ${taskId}` 
          };
        
        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        message: `Failed to ${action} task`
      };
    }
  },
});
