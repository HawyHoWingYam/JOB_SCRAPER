import React from 'react';
import { createRoot } from 'react-dom/client';
import SkillTags from '../../src/components/SkillTags';
import '../../src/index.css';
import '../../src/App.css';

window.skillTagActivations = [];
createRoot(document.getElementById('root')).render(
  <SkillTags
    skills={['Python', 'React']}
    onSkillClick={skill => window.skillTagActivations.push(skill)}
  />,
);
