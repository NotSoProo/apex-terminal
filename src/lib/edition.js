// Which app this build is (issue #84). One codebase, two editions, picked when building:
//   owner   (default) NSF², Atul's own: Kite, investments, Offline and prop.
//   student VITE_EDITION=student: NSF² Learn, the students' app. Prop only for everyone on it (the admin too), no
//           Kite, and no looking at another student's journal. Hosted on its own Vercel account (the student admin's), so the
//           students never share Atul's free cloud allowance.
// Node (the unit tests) has no import.meta.env: there it's the owner edition unless NSF_EDITION says otherwise.
const fromBuild = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_EDITION : undefined;
const fromNode = globalThis.process?.env?.NSF_EDITION;

export const EDITION = (fromBuild ?? fromNode) === "student" ? "student" : "owner";
export const STUDENT = EDITION === "student";
/** Where NSF² Learn lives (its own Vercel account): your app points a former member's device there */
export const LEARN_URL = "https://nsf-learn.vercel.app";
/** The app's name as people see it */
export const APP_NAME = STUDENT ? "NSF² Learn" : "NSF²";
