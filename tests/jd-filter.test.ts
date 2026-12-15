import test from "node:test";
import assert from "node:assert/strict";
import {
  extractRequirementsFromJd,
  extractSkillsFromText,
  scoreStudentAgainstJd,
} from "../src/modules/students/utils/jd-matcher";

test("extractSkillsFromText extracts canonical skills without false positives on C or Go", () => {
  const skills = extractSkillsFromText(
    "Looking for a good campus engineer with ReactJS, Node.js, PostgreSQL, and Docker experience."
  );
  assert.deepEqual(skills.sort(), ["Docker", "Node.js", "PostgreSQL", "React"]);
  assert.ok(!skills.includes("C"));
  assert.ok(!skills.includes("Go"));
});

test("extractSkillsFromText matches explicit C and Go tokens", () => {
  const skills = extractSkillsFromText("Must know C, C++, and Go (Golang).");
  assert.deepEqual(skills.sort(), ["C", "C++", "Go"]);
});

test("extractRequirementsFromJd detects CGPA and zero-arrears constraints", () => {
  const reqs = extractRequirementsFromJd(
    "Full Stack Developer: React, TypeScript, Prisma. Minimum CGPA 7.5 with 0 active backlogs."
  );
  assert.equal(reqs.minCgpa, 7.5);
  assert.equal(reqs.maxArrears, 0);
  assert.ok(reqs.skills.includes("Full Stack"));
  assert.ok(reqs.skills.includes("React"));
  assert.ok(reqs.skills.includes("TypeScript"));
  assert.ok(reqs.skills.includes("Prisma"));
});

test("scoreStudentAgainstJd ranks profile + project proof above partial matches", () => {
  const required = ["React", "Node.js", "PostgreSQL", "Docker"];

  const strongCandidate = scoreStudentAgainstJd(
    {
      specializations: ["React", "Node.js", "PostgreSQL"],
      preferredRoles: ["Full Stack"],
      leetcodeCount: 150,
      projects: [
        {
          title: "Cloud Deployment Pipeline",
          description: "Containerized Node.js API with Docker and Postgres",
          skills: ["Docker", "Node.js", "PostgreSQL"],
        },
      ],
    },
    required
  );

  const partialCandidate = scoreStudentAgainstJd(
    {
      specializations: ["React"],
      preferredRoles: [],
      leetcodeCount: 50,
      projects: [],
    },
    required
  );

  assert.equal(strongCandidate.matchPercent, 100);
  assert.deepEqual(strongCandidate.missingSkills, []);
  assert.equal(strongCandidate.matchedProjectCount, 1);

  assert.equal(partialCandidate.matchPercent, 25);
  assert.deepEqual(partialCandidate.matchedSkills, ["React"]);
  assert.deepEqual(partialCandidate.missingSkills, ["Node.js", "PostgreSQL", "Docker"]);
  assert.ok(strongCandidate.score > partialCandidate.score);
});
