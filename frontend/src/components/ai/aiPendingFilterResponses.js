export class AIPendingFilterPayloadError extends Error {
  constructor(path) {
    super('AI pending filter choices response is unavailable.');
    this.name = 'AIPendingFilterPayloadError';
    this.path = path;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonblankString = (value) => typeof value === 'string' && Boolean(value.trim());
const isOptionalString = (value) => value == null || typeof value === 'string';
const isSafeNonnegativeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function requireField(condition, path) {
  if (!condition) throw new AIPendingFilterPayloadError(path);
}

function validateOptionalTextFields(value, fields, path) {
  for (const field of fields) {
    requireField(!hasOwn(value, field) || isOptionalString(value[field]), `${path}.${field}`);
  }
}

function validateOptionalObjectArray(value, field, path, validateItem) {
  if (!hasOwn(value, field)) return;
  requireField(Array.isArray(value[field]), `${path}.${field}`);
  value[field].forEach((item, index) => validateItem(item, `${path}.${field}[${index}]`));
}

function validatePathNode(node, path) {
  requireField(isObject(node), path);
  validateOptionalTextFields(node, ['id', 'name'], path);
  if (hasOwn(node, 'source_position')) {
    requireField(isSafeNonnegativeInteger(node.source_position), `${path}.source_position`);
  }
}

function validateClassificationOption(option, path) {
  requireField(isObject(option), path);
  validateOptionalTextFields(option, ['id', 'source_site', 'name', 'breadcrumb'], path);
}

function validateClassification(classification, path) {
  requireField(isObject(classification), path);
  validateOptionalTextFields(classification, ['id', 'source_site', 'name'], path);
  if (hasOwn(classification, 'subclassifications')) {
    requireField(Array.isArray(classification.subclassifications), `${path}.subclassifications`);
    classification.subclassifications.forEach((value, index) => {
      requireField(isNonblankString(value), `${path}.subclassifications[${index}]`);
    });
  }
  validateOptionalObjectArray(
    classification,
    'subclassification_options',
    path,
    validateClassificationOption,
  );
}

function validateClassificationPath(pathValue, path) {
  requireField(isObject(pathValue), path);
  validateOptionalObjectArray(pathValue, 'nodes', path, validatePathNode);
}

function validateSource(source, path) {
  requireField(isObject(source), path);
  requireField(isNonblankString(source.source_site), `${path}.source_site`);
  validateOptionalObjectArray(source, 'classification_paths', path, validateClassificationPath);
  validateOptionalObjectArray(source, 'classifications', path, validateClassification);
}

export function decodeAIPendingFilterOptions(payload) {
  requireField(isObject(payload), '$');
  requireField(Array.isArray(payload.sources), '$.sources');
  payload.sources.forEach((source, index) => validateSource(source, `$.sources[${index}]`));
  return payload;
}
