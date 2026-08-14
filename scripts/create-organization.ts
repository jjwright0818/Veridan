// Founder-run organization provisioning (no web UI — out of scope per
// the org-code feature spec; run by hand via
// `npx tsx scripts/create-organization.ts "Some District Name"`).
//
// Generates a fresh teacher_code and student_code
// (src/lib/org/codes.ts's generateOrganizationCode) and inserts the row
// (supabase/migrations/0017_organizations.sql). Prints both codes once
// so the founder can copy them out to the org's contact directly — the
// database is the only other place they're stored (plaintext, same
// trust level as the existing SIGNUP_ACCESS_KEY env var). Anyone who
// later enters the teacher code at signup becomes an educator in this
// org; anyone entering the student code becomes a student in this org
// (src/app/api/auth/set-role/route.ts). No route reads this script's
// output back out of the database in plaintext after this point.
//
// Usage:
//   npx tsx scripts/create-organization.ts "Some District Name"

process.loadEnvFile('.env');

import { createAdminClient } from '../src/lib/db/admin';
import { generateOrganizationCode } from '../src/lib/org/codes';

async function main() {
  const name = process.argv.slice(2).join(' ').trim();
  if (!name) {
    throw new Error('Usage: npx tsx scripts/create-organization.ts "Organization Name"');
  }

  const db = createAdminClient();

  for (let attempt = 0; attempt < 5; attempt++) {
    const teacherCode = generateOrganizationCode('teacher', name);
    const studentCode = generateOrganizationCode('student', name);
    const { data, error } = await db
      .from('organizations')
      .insert({ name, teacher_code: teacherCode, student_code: studentCode })
      .select('id, name, teacher_code, student_code')
      .single();

    if (!error && data) {
      console.log(`\nOrganization created: ${data.name} (${data.id})\n`);
      console.log(`  Teacher code:  ${data.teacher_code}`);
      console.log(`  Student code:  ${data.student_code}\n`);
      console.log('Distribute these out-of-band to the org contact. Anyone entering the');
      console.log('teacher code at signup becomes an educator in this org; anyone entering');
      console.log('the student code becomes a student in this org.');
      return;
    }
    if (error && error.code !== '23505') {
      throw new Error(error.message);
    }
    // 23505 = unique_violation on teacher_code/student_code — regenerate and retry.
  }

  throw new Error('Could not generate unique organization codes after 5 attempts.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
