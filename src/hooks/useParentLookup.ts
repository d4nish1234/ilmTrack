import { useState } from 'react';
import { findChildren } from '../services/student.service';
import { emailKey } from '../utils/email';

/**
 * Everywhere a parent is added, their email comes first and is looked up here
 * before a name is asked for ("Parents' names" in the root CLAUDE.md). One per
 * parent on the screen. Changing the email afterwards means looking up again,
 * since it is a different person.
 */
export function useParentLookup(classId: string) {
  const [checked, setChecked] = useState<{ email: string; signedUp: boolean } | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  const lookUp = async (email: string) => {
    setLookingUp(true);
    try {
      const found = await findChildren(classId, emailKey(email));
      setChecked({ email: emailKey(email), signedUp: !!found.parent?.signedUp });
      return found;
    } finally {
      setLookingUp(false);
    }
  };

  return {
    lookUp,
    lookingUp,
    /** This is the email last looked up, so the name can be shown. */
    isChecked: (email: string | undefined) => !!checked && checked.email === emailKey(email),
    /** They have an account: show their name, don't ask for it. */
    signedUp: !!checked?.signedUp,
    /** Someone already listed, whose name is known without looking up. */
    setChecked,
  };
}
