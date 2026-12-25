import { useState } from 'react';
import { useLocalSearchParams, useSegments } from 'expo-router';

/**
 * Which student a screen is about, and where its sibling screens are. The
 * same screens open from the Classes tab (for the class's teachers) and from
 * the Organization tab (for the school's admins, who may not teach the class).
 */
export function useStudentRoute() {
  const { classId, studentId } = useLocalSearchParams<{ classId: string; studentId: string }>();
  // Kept from when the screen opened: segments follow the tab in front, and
  // this screen stays mounted when the person switches tabs.
  const segments = useSegments() as string[];
  const [asOrgAdmin] = useState(segments.includes('organization'));
  const classPath = `/(teacher)/${asOrgAdmin ? 'organization/class' : 'classes'}/${classId}` as const;
  return { classId, studentId, asOrgAdmin, classPath, studentPath: `${classPath}/students/${studentId}` as const };
}
