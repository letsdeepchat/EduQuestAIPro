import React from 'react';

/**
 * Safely renders a value that might be a string, number, or a complex object.
 * This prevents React error #31 (Objects are not valid as a React child).
 */
export const safeRender = (value: any): React.ReactNode => {
  if (value === null || value === undefined) return 'N/A';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  
  // If it's an object, try to extract meaningful content
  if (typeof value === 'object') {
    // Special handling for common syllabus object structures
    if (value.summary) return String(value.summary);
    if (value.officialLinks) return String(value.officialLinks);
    if (value.changes) return String(value.changes);
    
    // If it's an array, join it
    if (Array.isArray(value)) {
      return value.map(item => safeRender(item)).join(', ');
    }
    
    // Fallback: stringify or show first value
    try {
      const keys = Object.keys(value);
      if (keys.length > 0) {
        const firstVal = value[keys[0]];
        if (typeof firstVal === 'string' || typeof firstVal === 'number') {
          return String(firstVal);
        }
      }
      return JSON.stringify(value);
    } catch (e) {
      return '[Complex Data]';
    }
  }
  
  return String(value);
};
