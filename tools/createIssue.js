/**
 * tools/createIssue.js
 * Tool: create_issue
 * Creates a new issue in a Redmine project.
 */

import { get, post } from '../redmineClient.js';
import { resolveSprintId, resolveProjectData } from './utils.js';
import { resolveTrackerId, resolvePriorityId } from './lookups.js';

export const definition = {
  name: 'create_issue',
  description:
    'Create a new issue in a Redmine project. IMPORTANT: never call this tool again for the same issue after an error. ' +
    'Some Redmine instances answer HTTP 40x (e.g. 403/404) even though the issue WAS created; this tool detects that case ' +
    'and returns the created issue. If it returns do_not_retry: true, verify with get_backlog/get_sprint_issues instead of retrying.',
  inputSchema: {
    type: 'object',
    properties: {
      project_id: {
        type: 'string',
        description: 'The project identifier (slug or numeric ID).',
      },
      subject: {
        type: 'string',
        description: 'Title/subject of the issue.',
      },
      description: {
        type: 'string',
        description: 'Detailed description of the issue.',
      },
      tracker_id: {
        type: ['number', 'string'],
        description:
          'Tracker (issue type) of the issue: its name (e.g. "Spike", "Feature", "Riesgo") or numeric ID. ' +
          'Names are resolved automatically against the trackers enabled in the project; use get_issue_options to list them.',
      },
      priority_id: {
        type: ['number', 'string'],
        description: 'Priority name (e.g. "High") or numeric ID (optional, defaults to Normal).',
      },
      assigned_to_id: {
        type: 'number',
        description: 'User ID to assign the issue to (optional).',
      },
      estimated_hours: {
        type: 'number',
        description: 'Estimated hours for the issue (optional).',
      },
      sprint_id: {
        type: ['number', 'string'],
        description: 'Sprint ID or name to assign the issue to immediately (optional).',
      },
      parent_issue_id: {
        type: 'number',
        description: 'ID of the parent issue (optional).',
      },
      custom_fields: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'number' },
            value: { type: ['string', 'number', 'array'] },
          },
          required: ['id', 'value'],
        },
        description: 'Custom fields for the issue (optional).',
      },
    },
    required: ['project_id', 'subject', 'tracker_id'],
  },
};

export async function handler({
  project_id,
  subject,
  description = '',
  tracker_id,
  priority_id,
  assigned_to_id,
  estimated_hours,
  sprint_id,
  parent_issue_id,
  custom_fields,
}) {
  if (!project_id) throw new Error('project_id is required');
  if (!subject) throw new Error('subject is required');
  if (!tracker_id) throw new Error('tracker_id is required');

  const projectData = await resolveProjectData(project_id);
  const resolved_tracker_id = await resolveTrackerId(tracker_id, projectData.identifier);
  const resolved_priority_id = await resolvePriorityId(priority_id);
  const resolved_sprint_id = sprint_id ? await resolveSprintId(sprint_id, projectData.identifier) : undefined;

  const issuePayload = {
    project_id: projectData.id,
    subject,
    description,
    tracker_id: resolved_tracker_id,
    ...(resolved_priority_id && { priority_id: resolved_priority_id }),
    ...(assigned_to_id && { assigned_to_id }),
    ...(estimated_hours && { estimated_hours }),
    ...(resolved_sprint_id && { sprint_id: resolved_sprint_id }),
    ...(parent_issue_id && { parent_issue_id }),
    ...(custom_fields && { custom_fields }),
  };

  let issue;
  let warning;
  try {
    const data = await post('/issues.json', { issue: issuePayload });
    issue = data.issue;
  } catch (err) {
    // Same behavior as the redmine-crear-tareas-rig skill: a 40x on create is expected
    // in some Redmine setups and the issue IS created. Never retry; recover it instead.
    if (!(err.statusCode >= 400 && err.statusCode < 500) || err.statusCode === 422) throw err;
    issue = await findRecentlyCreatedIssue(projectData.id, { subject, parent_issue_id });
    if (!issue) {
      err.message += ` (HTTP ${err.statusCode} on create: the issue may have been created anyway. ` +
        'DO NOT retry create_issue; verify with get_backlog / get_sprint_issues by subject first.)';
      err.code = 'DO_NOT_RETRY';
      throw err;
    }
    warning = `Redmine answered HTTP ${err.statusCode} on create, but the issue was created (recovered by subject). Do not retry.`;
  }

  return {
    ...(warning && { warning }),
    success: true,
    issue: {
      id: issue.id,
      subject: issue.subject,
      status: issue.status?.name,
      priority: issue.priority?.name,
      tracker: issue.tracker?.name,
      project: issue.project?.name,
      created_on: issue.created_on,
      url: `${process.env.REDMINE_URL}/issues/${issue.id}`,
    },
  };
}

/**
 * Looks up the newest issues of the project and returns the one matching subject
 * (and parent when given). Tracker is not matched: Redmine may store a different one. Retries a few times in case Redmine is slow.
 */
async function findRecentlyCreatedIssue(projectId, { subject, parent_issue_id }) {
  const target = subject.trim().toLowerCase();
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
    try {
      const data = await get('/issues.json', {
        project_id: projectId,
        status_id: '*',
        sort: 'id:desc',
        limit: 25,
      });
      const match = (data.issues || []).find(
        (i) =>
          i.subject?.trim().toLowerCase() === target &&
          (!parent_issue_id || i.parent?.id === parent_issue_id)
      );
      if (match) return match;
    } catch {
      // ignore lookup errors and try again
    }
  }
  return null;
}
