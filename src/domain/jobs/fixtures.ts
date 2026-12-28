// Fictional, hand-written advertisements. Suitable for public demos and tests.
export const jobFixtures = [
  {
    id: 'english-hybrid',
    label: 'Fictional UK hybrid engineering role',
    text: 'Company: Lantern Grove Labs (fictional)\nJob title: Frontend Engineer\nJob reference: LGL-101\nLocation: London, UK\nWorking arrangement: Hybrid\nEmployment type: Full-time\nExperience level: Mid-level\nSalary: £45,000–£60,000 per annum\nRequired skills: TypeScript, React, accessibility\nDesirable skills: Playwright, design systems\nVisa sponsorship: Not available\nApplication deadline: 2027-02-15\nResponsibilities:\n- Build accessible interfaces and collaborate with designers.',
  },
  {
    id: 'chinese-remote',
    label: 'Fictional Chinese-language remote role',
    text: '公司：星灯科技（虚构）\n职位：数据分析师\n岗位编号：XL-202\n工作地点：上海\n办公方式：远程办公\n工作性质：全职\n薪资：人民币 2万–3万 每月\n必备技能：Python、SQL\n加分项：数据可视化\n申请截止：2027年3月1日',
  },
  {
    id: 'missing-fields',
    label: 'Fictional advertisement with missing details',
    text: 'Job title: Research Assistant (fictional example)\nLocation: Bristol\nEmployment type: Part-time\nResponsibilities:\n- Organise study materials and document findings.\nSalary: Competitive',
  },
] as const;
