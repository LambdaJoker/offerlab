// JD 结构化提取 mock（移植自 backend/app/llm/jd.py）。
export function extractJd(text: string): Record<string, any> {
  const low = text.toLowerCase();
  const SKILL_KEYS = ["rag", "fastapi", "react", "typescript", "python", "c++", "cpp", "sql", "postgres",
    "docker", "langchain", "agent", "prompt", "embedding", "向量", "检索", "linux", "git",
    "tailwind", "node", "redis", "kafka", "pytorch", "transformer", "llm", "大模型"];
  const req = SKILL_KEYS.filter((k) => low.includes(k));
  const salary = text.match(/\d+[kK千]?\s*[-~至]\s*\d+[kK千]?/);
  const loc = text.match(/(北京|上海|深圳|杭州|广州|成都|远程|南京|武汉|西安)/);
  const deadline = text.match(/(20\d{2}[-/年]\d{1,2}[-/月]\d{1,2})/);
  const title = text.match(/(招聘|诚聘|招)[:：]?\s*([^\n,，]{2,20})/);
  return {
    title: title ? title[2].trim() : "AI 应用开发实习生",
    company: "",
    required_skills: req.length ? req : ["python", "llm"],
    bonus_skills: ["rag", "agent", "langchain"].filter((k) => low.includes(k) && !req.includes(k)),
    salary: salary ? salary[0] : "",
    location: loc ? loc[1] : "",
    deadline: deadline ? deadline[1] : "",
  };
}