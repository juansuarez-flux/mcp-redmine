/**
 * tools/getIssueOptions.js
 * Tool: get_issue_options
 * Lists the trackers enabled in a project, plus issue statuses and priorities, with their IDs.
 */

import { resolveProjectData } from './utils.js';
import { getProjectTrackers, getStatuses, getPriorities } from './lookups.js';

export const definition = {
  name: 'get_issue_options',
  description:
    'List the trackers (issue types) available in a project, and the issue statuses and priorities, with their IDs. ' +
    'Not required before create_issue/update_issue: those tools accept names (e.g. "Spike", "Riesgo", "High").',
  inputSchema: {
    type: 'object',
    properties: {
      project_id: {
        type: 'string',
        description: 'The project identifier (slug or numeric ID). If omitted, all trackers of the instance are listed.',
      },
    },
  },
};

export async function handler({ project_id } = {}) {
  const projectData = project_id ? await resolveProjectData(project_id) : { identifier: null };
  const [trackers, statuses, priorities] = await Promise.all([
    getProjectTrackers(projectData.identifier),
    getStatuses().catch(() => []),
    getPriorities().catch(() => []),
  ]);
  return { project_id: projectData.identifier, trackers, statuses, priorities };
}
