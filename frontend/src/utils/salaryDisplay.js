export function formatSalaryDisplay(job) {
  const value = job.salary_range;
  if (value != null && String(value).trim() && !/^n\/a$/i.test(String(value).trim())) {
    return value;
  }
  const minimum = typeof job.salary_min === 'number' && Number.isFinite(job.salary_min) ? job.salary_min : null;
  const maximum = typeof job.salary_max === 'number' && Number.isFinite(job.salary_max) ? job.salary_max : null;
  const currency = String(job.salary_currency || '').trim();
  const amount = number => `${currency ? `${currency} ` : ''}${number.toLocaleString('en-HK')}`;
  if (minimum !== null && maximum !== null) {
    return minimum === maximum ? amount(minimum) : `${amount(minimum)}–${maximum.toLocaleString('en-HK')}`;
  }
  if (minimum !== null) return `${amount(minimum)} or more`;
  if (maximum !== null) return `Up to ${amount(maximum)}`;
  return job.origin === 'manual_entry' ? 'Salary not provided' : 'Salary not provided in this posting';
}

