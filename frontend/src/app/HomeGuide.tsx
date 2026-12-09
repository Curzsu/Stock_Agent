import { useState } from 'react';
import { useScrollReveal } from '../shared/ui/useScrollReveal';
import styles from './HomeGuide.module.css';

const steps = [
  { title: '输入标的', description: '登录后，输入公司名称或股票代码（如 600519），提交研究任务。' },
  { title: '多智能体并行分析', description: '基本面、技术面、估值、新闻四路智能体并行研判，工作台展示分析进度。' },
  { title: '汇总生成报告', description: '汇总智能体整合四路结论，生成包含投资建议、风险提示与综合研判的报告。' },
  { title: '查看与下载', description: '在线阅读或下载 PDF，也可以从历史报告中回看。' },
];

const questions = [
  {
    question: '分析的数据来源是什么？',
    answer: '行情和财务数据来自 BaoStock 等公开数据源。分析还会参考公开财报与新闻信息。',
  },
  {
    question: '分析包含哪些维度？',
    answer: '包含基本面（财务指标、盈利能力）、技术面（价格趋势、成交量）、估值（市盈率、内在价值）和新闻舆情四个维度，并汇总为综合研判。',
  },
  {
    question: '如何使用本系统？',
    answer: '登录后，在首页输入公司名称或股票代码，点击「开始分析」。报告完成后可在线查看、下载 PDF，或从个人历史中重新打开。',
  },
  {
    question: '分析需要多长时间？',
    answer: '实际耗时取决于数据查询和模型响应。分析期间可以在工作台查看各环节进度。',
  },
];

export function HomeGuide() {
  const [guideHeading, setGuideHeading] = useState<HTMLHeadingElement | null>(null);
  const [stepList, setStepList] = useState<HTMLOListElement | null>(null);
  const [faqHeading, setFaqHeading] = useState<HTMLHeadingElement | null>(null);
  const [questionList, setQuestionList] = useState<HTMLDivElement | null>(null);
  useScrollReveal(guideHeading, true);
  useScrollReveal(stepList, true);
  useScrollReveal(faqHeading, true);
  useScrollReveal(questionList, true);

  return (
    <>
      <section className={styles.section} aria-labelledby="analysis-guide-title">
        <h2 id="analysis-guide-title" ref={setGuideHeading}>如何获得一份深度分析</h2>
        <ol className={styles.steps} ref={setStepList}>
          {steps.map(({ title, description }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className={`${styles.section} ${styles.faq}`} aria-labelledby="analysis-faq-title">
        <h2 id="analysis-faq-title" ref={setFaqHeading}>常见问题</h2>
        <div className={styles.questions} ref={setQuestionList}>
          {questions.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
