// The test resume and profile shared by flows.e2e.ts and android.e2e.ts (a test file can't import another: it would re-register its tests).
import { newProfile, prefill, resumeFromParsed } from "@offerlane/core";

export const RESUME = "Test Person\ntest@example.com\nLondon, UK\nSenior Data Scientist, Acme (2022 - now)\n" +
  "- Built demand forecasting for 1,200 products, cutting error by 30%.\n- Led 4 analysts on pricing experiments in Python and SQL.\n" +
  "Data Analyst, Initrode (2019 - 2022)\n- Automated 12 weekly reports with dbt and Airflow.\nSkills: Python, SQL, dbt, Airflow, forecasting\n";
export const PARSED = {
  name: "Test Person", email: "test@example.com", phone: "", location: "London, UK", links: { linkedin: "", github: "", portfolio: "" },
  headline: "Data Scientist", summary: "",
  experience: [{ company: "Acme", title: "Senior Data Scientist", location: "London", dates: "2022 - now",
                 bullets: ["Built demand forecasting for 1,200 products, cutting error by 30%.", "Led 4 analysts on pricing experiments in Python and SQL."] },
               { company: "Initrode", title: "Data Analyst", location: "", dates: "2019 - 2022", bullets: ["Automated 12 weekly reports with dbt and Airflow."] }],
  projects: [], education: [], skills: [{ label: "Skills", items: "Python, SQL, dbt, Airflow, forecasting" }], certifications: [], extras: [],
  years_experience: 5, seniority: "senior", field: "data science", suggested_titles: ["Data Scientist", "ML Engineer"], top_skills: ["python", "sql", "forecasting"],
};

export const content = resumeFromParsed(PARSED, "main", "Main");
export const me = { resume: { name: "main", label: "Main", is_default: true, content, source_text: RESUME, source_file: "cv.txt", created: "2026-11-01T00:00:00Z" },
             profile: { ...prefill(newProfile(), content), authorization: { citizenship: "", authorized_countries: ["United Kingdom"], needs_sponsorship: true } } };
