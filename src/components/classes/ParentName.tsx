import React from 'react';
import { useWatch, type Control, type FieldValues, type Path } from 'react-hook-form';
import { CardFixedName, Input } from '../common';

interface ParentNameProps<T extends FieldValues> {
  control: Control<T>;
  firstName: Path<T>;
  lastName: Path<T>;
  signedUp: boolean;
}

/** A parent's name under their email: theirs once they've signed up, else fields to type in. */
export function ParentName<T extends FieldValues>({ control, firstName, lastName, signedUp }: ParentNameProps<T>) {
  const first = useWatch({ control, name: firstName });
  const last = useWatch({ control, name: lastName });
  if (signedUp) return <CardFixedName firstName={first ?? ''} lastName={last ?? ''} />;
  return (
    <>
      <Input control={control} name={firstName} label="First Name *" autoCapitalize="words" />
      <Input control={control} name={lastName} label="Last Name *" autoCapitalize="words" />
    </>
  );
}
