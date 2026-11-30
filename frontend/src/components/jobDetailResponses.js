import { ApiRequestError } from '../api/client';

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isId = value => typeof value === 'string' && Boolean(value.trim());
const optionalText = value => value == null || typeof value === 'string';
const textFields = (record, fields) => fields.every(field => optionalText(record[field]));
const optionalList = (value, check) => value == null || (Array.isArray(value) && value.every(check));
const optionalUniqueList = (value, check, identity) => value == null || (
  Array.isArray(value)
  && value.every(check)
  && new Set(value.map(identity)).size === value.length
);
const employmentType = value => isRecord(value) && isId(value.code) && typeof value.label === 'string';

function readError(message, requestId) {
  return new ApiRequestError(message, { code: 'INVALID_RESPONSE', requestId });
}

// Check consumed facts and render/navigation identities, not every backend field.
// Missing optional evidence retains its existing unavailable presentation.
export function decodeJobDetail(data, jobId, requestId) {
  if (!isRecord(data) || !isId(data.id) || data.id !== jobId
    || typeof data.title !== 'string'
    || !textFields(data, ['company_name', 'description', 'location', 'origin',
      'ai_summary', 'company_ai_description', 'original_job_url'])
    || (data.manual_editable != null && typeof data.manual_editable !== 'boolean')
    || (data.manual_editable === true && !isId(data.company_id))
    || !optionalUniqueList(data.employment_types, employmentType, item => item.code)
    || !optionalUniqueList(data.source_classification_paths, path => isRecord(path) && isId(path.id)
      && optionalList(path.nodes, node => isRecord(node) && optionalText(node.label)), path => path.id)
    || !optionalUniqueList(data.source_employment_labels, label => isRecord(label) && isId(label.id)
      && textFields(label, ['raw_label', 'raw_code', 'mapped_type_code']), label => label.id)
    || !optionalList(data.skill_state?.skills, skill => isRecord(skill) && optionalText(skill.name))) {
    throw readError('Job details could not be read. Try again.', requestId);
  }
  return data;
}

export function decodeJobRecommendations(data, jobId, requestId) {
  if (!isRecord(data) || data.source_job_id !== jobId
    || typeof data.result_source !== 'string'
    || !Array.isArray(data.recommendations)
    || !data.recommendations.every(job => isRecord(job) && isId(job.id)
      && typeof job.title === 'string'
      && textFields(job, ['company_name', 'location', 'reason', 'origin'])
      && optionalList(job.employment_types, employmentType))
    || new Set(data.recommendations.map(job => job.id)).size !== data.recommendations.length) {
    throw readError('Related jobs could not be read. Try again.', requestId);
  }
  return data;
}
