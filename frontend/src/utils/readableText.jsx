import { Fragment } from 'react';

export function readableJoinedText(value) {
  if (typeof value !== 'string') return value;
  return value.split(/([/+]+)/).map((part, index) => (
    <Fragment key={index}>{part}{/^[+/]+$/.test(part) && <wbr />}</Fragment>
  ));
}
