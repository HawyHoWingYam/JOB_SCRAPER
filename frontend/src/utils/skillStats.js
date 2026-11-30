const nonblankString = value => typeof value === "string" && value.trim().length > 0;

export function isSkillStatsPayload(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Array.isArray(value.skills)
    && value.skills.every(skill => skill && typeof skill === "object" && !Array.isArray(skill)
      && nonblankString(skill.code) && nonblankString(skill.name)
      && (skill.dashboard_bucket === null || nonblankString(skill.dashboard_bucket))));
}
