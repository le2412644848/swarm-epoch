import { ResourceKind } from './types';

/* ── 成就/里程碑系统 ── */

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  /** 永久 buff 类型 */
  buff?: { type: 'speed' | 'prod' | 'egg'; mult: number };
  /** 一次性资源奖励 */
  reward?: Partial<Record<ResourceKind, number>>;
  rpReward?: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // ─── 虫口里程碑 ───
  { id: 'pop10', name: '初具规模', desc: '虫口达到10', buff: { type: 'prod', mult: 1.05 }, rpReward: 10 },
  { id: 'pop30', name: '蓬勃发展的虫群', desc: '虫口达到30', buff: { type: 'prod', mult: 1.05 }, rpReward: 20 },
  { id: 'pop60', name: '虫群洪流', desc: '虫口达到60', buff: { type: 'speed', mult: 1.05 }, rpReward: 30 },
  { id: 'pop100', name: '百万虫军', desc: '虫口达到100', buff: { type: 'prod', mult: 1.1 }, rpReward: 50 },
  { id: 'pop200', name: '虫群意志', desc: '虫口达到200', buff: { type: 'egg', mult: 0.9 }, rpReward: 100 },

  // ─── 建造里程碑 ───
  { id: 'room1', name: '第一间巢室', desc: '建造第一间巢室', rpReward: 5 },
  { id: 'room5', name: '巢穴扩张', desc: '拥有5间巢室', buff: { type: 'prod', mult: 1.05 }, rpReward: 15 },
  { id: 'room10', name: '地下都市', desc: '拥有10间巢室', buff: { type: 'prod', mult: 1.1 }, rpReward: 30 },

  // ─── 科技里程碑 ───
  { id: 'tech1', name: '启蒙', desc: '研究第一项科技', rpReward: 10 },
  { id: 'tech5', name: '学者', desc: '研究5项科技', buff: { type: 'prod', mult: 1.05 }, rpReward: 25 },
  { id: 'tech15', name: '科技巨擘', desc: '研究15项科技', buff: { type: 'prod', mult: 1.1 }, rpReward: 60 },
  { id: 'tech30', name: '全知全能', desc: '研究全部30项科技', buff: { type: 'prod', mult: 1.2 }, rpReward: 200 },

  // ─── 探索里程碑 ───
  { id: 'boss1', name: '初次猎杀', desc: '击败第一个Boss', reward: { organic: 10 }, rpReward: 20 },
  { id: 'boss4', name: '群落征服者', desc: '击败4个Boss', buff: { type: 'speed', mult: 1.05 }, rpReward: 40 },
  { id: 'boss8', name: '虫群之主', desc: '击败全部8个Boss', buff: { type: 'prod', mult: 1.15 }, rpReward: 100 },

  // ─── 外交里程碑 ───
  { id: 'contact1', name: '第一次接触', desc: '与一个文明建立联系', rpReward: 10 },
  { id: 'alliance1', name: '盟友', desc: '与一个文明结成联盟', buff: { type: 'prod', mult: 1.05 }, rpReward: 30 },

  // ─── 经济里程碑 ───
  { id: 'res500', name: '小有积蓄', desc: '任意资源达到500', rpReward: 15 },
  { id: 'res2000', name: '资源大亨', desc: '任意资源达到2000', buff: { type: 'prod', mult: 1.05 }, rpReward: 40 },

  // ─── 阶段里程碑 ───
  { id: 'phase1', name: '新纪元', desc: '进入Phase 1', rpReward: 15 },
  { id: 'phase2', name: '银河纪元', desc: '进入Phase 2', buff: { type: 'prod', mult: 1.1 }, rpReward: 50 },
];

/** 成就ID→定义 快速查找 */
export const ACHIEVEMENT_MAP = new Map(ACHIEVEMENTS.map(a => [a.id, a]));
