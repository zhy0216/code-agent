import { z } from "zod";
import { createTool } from "@mastra/core/tools";
import { databaseService } from '@ant-colony/database';

export const projectTool = createTool({
  id: "project_tool",
  description: "Manage projects - create, list, and get project information",
  inputSchema: z.object({
    action: z.enum(["create", "list", "get", "update"]),
    name: z.string().optional(),
    description: z.string().optional(),
    id: z.string().optional(),
  }),
  execute: async (params: any) => {
    const { action, name, description, id } = params;
    try {
      switch (action) {
        case "create":
          if (!name) throw new Error("Project name is required for creation");
          
          // TODO: In a real implementation, we'd need a user ID. For now, using a default.
          const ownerId = "default-user-id";
          
          const newProject = await databaseService.projects.create({
            name,
            description: description || "",
            status: "active",
            ownerId
          });
          
          return { 
            success: true, 
            project: newProject, 
            message: `Created project "${name}"` 
          };
        
        case "list":
          const projects = await databaseService.projects.getAll();
          return { 
            success: true, 
            projects, 
            message: `Found ${projects.length} projects` 
          };
        
        case "get":
          if (!id) throw new Error("Project ID is required");
          
          const project = await databaseService.projects.getById(id);
          if (!project) {
            throw new Error(`Project with ID ${id} not found`);
          }
          
          return { 
            success: true, 
            project, 
            message: `Retrieved project ${id}` 
          };
        
        case "update":
          if (!id) throw new Error("Project ID is required for update");
          
          const updates: { name?: string; description?: string; status?: string } = {};
          if (name) updates.name = name;
          if (description) updates.description = description;
          
          const updatedProject = await databaseService.projects.update(id, updates);
          
          return { 
            success: true, 
            project: updatedProject, 
            message: `Updated project ${id}` 
          };
        
        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        message: `Failed to ${action} project`
      };
    }
  },
});
