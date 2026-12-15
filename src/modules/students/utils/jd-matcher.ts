export interface ExtractedJdRequirements {
  skills: string[];
  minCgpa?: number;
  maxArrears?: number;
}

export interface JdCandidateInput {
  specializations: string[];
  preferredRoles: string[];
  leetcodeCount: number;
  projects: Array<{
    title: string;
    description?: string | null;
    skills: string[];
  }>;
}

export interface JdMatchScore {
  matchPercent: number;
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  matchedProjectCount: number;
}

interface SkillDefinition {
  canonical: string;
  aliases: string[];
  /** Case-sensitive word patterns for short/ambiguous tokens like `C` or `Go` */
  caseSensitiveAliases?: string[];
}

const SKILL_DEFINITIONS: SkillDefinition[] = [
  { canonical: "Full Stack", aliases: ["full stack", "full-stack", "fullstack"] },
  { canonical: "Frontend", aliases: ["frontend", "front-end", "front end"] },
  { canonical: "Backend", aliases: ["backend", "back-end", "back end"] },
  { canonical: "AI/ML", aliases: ["ai/ml", "machine learning", "artificial intelligence", "deep learning", "ml"] },
  { canonical: "Data Science", aliases: ["data science", "data analytics", "data analyst"] },
  { canonical: "Cloud & DevOps", aliases: ["cloud & devops", "devops", "cloud computing"] },
  { canonical: "Cybersecurity", aliases: ["cybersecurity", "cyber security", "infosec", "network security", "penetration testing"] },
  { canonical: "Mobile Dev", aliases: ["mobile dev", "mobile development", "mobile app"] },
  { canonical: "UI/UX", aliases: ["ui/ux", "ui ux", "user experience", "user interface"] },
  { canonical: "Embedded/IoT", aliases: ["embedded/iot", "embedded systems", "embedded c", "iot", "internet of things", "microcontroller"] },
  { canonical: "React", aliases: ["react", "reactjs", "react.js"] },
  { canonical: "Next.js", aliases: ["next.js", "nextjs"] },
  { canonical: "TypeScript", aliases: ["typescript"] },
  { canonical: "JavaScript", aliases: ["javascript", "ecmascript", "es6"] },
  { canonical: "Node.js", aliases: ["node.js", "nodejs", "node js"] },
  { canonical: "Express", aliases: ["express", "expressjs", "express.js"] },
  { canonical: "Python", aliases: ["python"] },
  { canonical: "Django", aliases: ["django"] },
  { canonical: "FastAPI", aliases: ["fastapi"] },
  { canonical: "Flask", aliases: ["flask"] },
  { canonical: "Java", aliases: ["java", "spring", "spring boot", "springboot"] },
  { canonical: "C++", aliases: ["c++", "cpp"] },
  { canonical: "C", aliases: [], caseSensitiveAliases: ["C"] },
  { canonical: "Go", aliases: ["golang"], caseSensitiveAliases: ["Go"] },
  { canonical: "Rust", aliases: ["rustlang"] },
  { canonical: "SQL", aliases: ["sql"] },
  { canonical: "PostgreSQL", aliases: ["postgresql", "postgres"] },
  { canonical: "MySQL", aliases: ["mysql"] },
  { canonical: "MongoDB", aliases: ["mongodb", "mongo"] },
  { canonical: "Redis", aliases: ["redis"] },
  { canonical: "Prisma", aliases: ["prisma"] },
  { canonical: "GraphQL", aliases: ["graphql"] },
  { canonical: "REST API", aliases: ["rest api", "restful", "rest apis"] },
  { canonical: "Docker", aliases: ["docker", "containers"] },
  { canonical: "Kubernetes", aliases: ["kubernetes", "k8s"] },
  { canonical: "AWS", aliases: ["aws", "amazon web services"] },
  { canonical: "Azure", aliases: ["azure", "microsoft azure"] },
  { canonical: "GCP", aliases: ["gcp", "google cloud"] },
  { canonical: "Terraform", aliases: ["terraform"] },
  { canonical: "Linux", aliases: ["linux", "unix", "bash", "shell scripting"] },
  { canonical: "Git", aliases: ["git", "github", "gitlab"] },
  { canonical: "CI/CD", aliases: ["ci/cd", "cicd", "github actions", "jenkins"] },
  { canonical: "HTML", aliases: ["html", "html5"] },
  { canonical: "CSS", aliases: ["css", "css3"] },
  { canonical: "Tailwind CSS", aliases: ["tailwind", "tailwindcss", "tailwind css"] },
  { canonical: "Angular", aliases: ["angular"] },
  { canonical: "Vue.js", aliases: ["vue", "vuejs", "vue.js"] },
  { canonical: "Flutter", aliases: ["flutter", "dart"] },
  { canonical: "React Native", aliases: ["react native"] },
  { canonical: "Android", aliases: ["android", "kotlin"] },
  { canonical: "iOS", aliases: ["swift", "swiftui"] },
  { canonical: "TensorFlow", aliases: ["tensorflow"] },
  { canonical: "PyTorch", aliases: ["pytorch"] },
  { canonical: "Scikit-Learn", aliases: ["scikit-learn", "sklearn"] },
  { canonical: "Pandas", aliases: ["pandas", "numpy"] },
  { canonical: "NLP", aliases: ["nlp", "natural language processing"] },
  { canonical: "LLM", aliases: ["llm", "llms", "generative ai", "genai", "rag", "langchain"] },
  { canonical: "Computer Vision", aliases: ["computer vision", "opencv"] },
  { canonical: "Power BI", aliases: ["power bi", "powerbi"] },
  { canonical: "Tableau", aliases: ["tableau"] },
  { canonical: "Figma", aliases: ["figma"] },
  { canonical: "Blockchain", aliases: ["blockchain", "solidity", "web3"] },
  { canonical: "Testing", aliases: ["playwright", "selenium", "cypress", "jest", "unit testing"] },
];

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const def of SKILL_DEFINITIONS) {
  ALIAS_TO_CANONICAL.set(def.canonical.toLowerCase(), def.canonical);
  for (const alias of def.aliases) {
    ALIAS_TO_CANONICAL.set(alias.toLowerCase(), def.canonical);
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsSkillToken(text: string, token: string, caseSensitive = false): boolean {
  const flags = caseSensitive ? "g" : "i";
  const pattern = new RegExp(`(^|[^a-zA-Z0-9_+#.])${escapeRegex(token)}(?=$|[^a-zA-Z0-9_+#])`, flags);
  return pattern.test(text);
}

export function normalizeSkillName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return ALIAS_TO_CANONICAL.get(trimmed.toLowerCase()) ?? trimmed;
}

export function extractSkillsFromText(text: string): string[] {
  if (!text || !text.trim()) return [];

  const found = new Set<string>();
  for (const def of SKILL_DEFINITIONS) {
    const matched =
      def.aliases.some((alias) => containsSkillToken(text, alias, false)) ||
      (def.caseSensitiveAliases ?? []).some((alias) => containsSkillToken(text, alias, true));

    if (matched) {
      found.add(def.canonical);
    }
  }
  return Array.from(found);
}

export function extractRequirementsFromJd(jdText: string): ExtractedJdRequirements {
  const skills = extractSkillsFromText(jdText);

  let minCgpa: number | undefined;
  const cgpaMatch =
    jdText.match(/(?:cgpa|gpa)\s*(?:of|>=|>|:|at\s*least|min(?:imum)?)?\s*(\d(?:\.\d{1,2})?)/i) ??
    jdText.match(/(\d(?:\.\d{1,2})?)\s*\+?\s*(?:cgpa|gpa)/i);
  if (cgpaMatch?.[1]) {
    const parsed = Number.parseFloat(cgpaMatch[1]);
    if (!Number.isNaN(parsed) && parsed > 0 && parsed <= 10) {
      minCgpa = parsed;
    }
  }

  let maxArrears: number | undefined;
  if (/\b(?:0|zero|no)\s+(?:active\s+)?(?:arrears|backlogs)\b/i.test(jdText)) {
    maxArrears = 0;
  }

  return { skills, minCgpa, maxArrears };
}

export function scoreStudentAgainstJd(
  candidate: JdCandidateInput,
  requiredSkills: string[]
): JdMatchScore {
  const normalizedRequired = Array.from(
    new Set(requiredSkills.map(normalizeSkillName).filter(Boolean))
  );

  if (normalizedRequired.length === 0) {
    return {
      matchPercent: 100,
      score: Math.min(candidate.leetcodeCount, 500) * 0.001,
      matchedSkills: [],
      missingSkills: [],
      matchedProjectCount: 0,
    };
  }

  const profileSet = new Set<string>();
  for (const s of [...candidate.specializations, ...candidate.preferredRoles]) {
    const norm = normalizeSkillName(s);
    if (norm) profileSet.add(norm.toLowerCase());
  }

  const projectSkillSets = candidate.projects.map((p) => {
    const set = new Set<string>();
    for (const s of p.skills) {
      const norm = normalizeSkillName(s);
      if (norm) set.add(norm.toLowerCase());
    }
    const text = `${p.title || ""} ${p.description || ""}`;
    for (const extracted of extractSkillsFromText(text)) {
      set.add(extracted.toLowerCase());
    }
    return set;
  });

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  const matchedProjectIndices = new Set<number>();
  let score = 0;

  for (const reqSkill of normalizedRequired) {
    const reqLower = reqSkill.toLowerCase();
    const inProfile =
      profileSet.has(reqLower) ||
      Array.from(profileSet).some((ps) => ps.includes(reqLower) || reqLower.includes(ps));

    let inProjects = false;
    projectSkillSets.forEach((pSet, idx) => {
      if (
        pSet.has(reqLower) ||
        Array.from(pSet).some((ps) => ps.includes(reqLower) || reqLower.includes(ps))
      ) {
        inProjects = true;
        matchedProjectIndices.add(idx);
      }
    });

    if (inProfile || inProjects) {
      matchedSkills.push(reqSkill);
      if (inProfile) score += 3;
      if (inProjects) score += 2;
    } else {
      missingSkills.push(reqSkill);
    }
  }

  const matchedProjectCount = matchedProjectIndices.size;
  score += matchedProjectCount * 0.5 + Math.min(candidate.leetcodeCount, 500) * 0.001;

  const matchPercent = Math.round((matchedSkills.length / normalizedRequired.length) * 100);

  return {
    matchPercent,
    score: Number(score.toFixed(3)),
    matchedSkills,
    missingSkills,
    matchedProjectCount,
  };
}
