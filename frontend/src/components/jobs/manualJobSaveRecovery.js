const PREFIX = 'manual-job-save:v1:';

function storageKey(method, url) {
  return `${PREFIX}${method}:${url}`;
}

function validCommand(command, method, url) {
  const payload = command?.payload;
  const company = payload?.company;
  const optionalText = (value) => value === null || typeof value === 'string';
  const optionalNumber = (value) => value === null || Number.isFinite(value);
  return command?.version === 1 && command.method === method && command.url === url
    && typeof command.key === 'string' && command.key.length > 0 && command.key.length <= 255
    && typeof command.companyName === 'string'
    && typeof payload?.title === 'string' && payload.title.trim().length > 0
    && optionalText(payload.description)
    && (company?.mode === 'existing'
      ? typeof company.company_id === 'string' && company.company_id.length > 0
      : company?.mode === 'new' && typeof company.name === 'string' && company.name.trim().length > 0
        && optionalText(company.website) && optionalText(company.location))
    && optionalNumber(payload.salary_min) && optionalNumber(payload.salary_max)
    && optionalNumber(payload.experience_min_years) && optionalNumber(payload.experience_max_years)
    && typeof payload.salary_currency === 'string' && optionalText(payload.location)
    && optionalText(payload.posted_date) && Array.isArray(payload.employment_type_codes)
    && payload.employment_type_codes.every((code) => typeof code === 'string')
    && (payload.duplicate_confirmation === undefined || typeof payload.duplicate_confirmation === 'string');
}

export function readManualSave(method, url) {
  try {
    const raw = window.sessionStorage.getItem(storageKey(method, url));
    if (raw === null) return null;
    const command = JSON.parse(raw);
    if (!validCommand(command, method, url)) throw new Error('Invalid saved command');
    return command;
  } catch (cause) {
    throw new Error('The previous save could not be read. Check saved command before saving again.', { cause });
  }
}

export function retainManualSave(command) {
  // Another form may already own this scope. Never overwrite an unknown result.
  const existing = readManualSave(command.method, command.url);
  if (existing) return existing;
  try {
    window.sessionStorage.setItem(storageKey(command.method, command.url), JSON.stringify(command));
    return command;
  } catch (cause) {
    throw new Error('This tab could not retain the save for recovery. No request was sent. Check browser storage and try again.', { cause });
  }
}

export function clearManualSave(command) {
  const current = readManualSave(command.method, command.url);
  if (!current || current.key !== command.key) return;
  try {
    window.sessionStorage.removeItem(storageKey(command.method, command.url));
  } catch (cause) {
    throw new Error('The save result was received, but recovery could not be cleared. Retry previous save to confirm it again.', { cause });
  }
}

export function manualSaveFormValue(command) {
  const p = command.payload;
  return {
    title: p.title,
    description: p.description || '',
    company: p.company.mode === 'existing'
      ? { mode: 'existing', value: { id: p.company.company_id, name: command.companyName } }
      : p.company,
    details: {
      salaryMin: p.salary_min ?? '', salaryMax: p.salary_max ?? '',
      salaryCurrency: p.salary_currency, location: p.location || '',
      employmentTypeCodes: p.employment_type_codes, postedDate: p.posted_date || '',
      experienceMin: p.experience_min_years ?? '', experienceMax: p.experience_max_years ?? '',
    },
  };
}
