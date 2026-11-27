/**
 * 类型包装层：真正的实现是 engine.mjs（浏览器与离线评估共用同一份）。
 * 这里只做导出转发，避免 TS 对纯 JS 模块做过度推断。
 */
// @ts-ignore
import * as E from './engine.mjs';

export const hydrateTaxonomy: any = (E as any).hydrateTaxonomy;
export const buildTermIndex: any = (E as any).buildTermIndex;
export const buildCorpus: any = (E as any).buildCorpus;
export const corpusStats: any = (E as any).corpusStats;
export const coverage: any = (E as any).coverage;
export const keywordBaseline: any = (E as any).keywordBaseline;
export const search: any = (E as any).search;
export const expandNodes: any = (E as any).expandNodes;
export const classifyDoc: any = (E as any).classifyDoc;
export const assignmentsFrom: any = (E as any).assignmentsFrom;
export const detectStudyType: any = (E as any).detectStudyType;
export const pathOf: any = (E as any).pathOf;
export const tokenize: any = (E as any).tokenize;
