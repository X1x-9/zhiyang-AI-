import type { SpaceSession } from "./space";

export type TutorialVideo = {
  name: string;
  author: string;
  duration: string;
  bvid: string;
};

export type SessionTutorial = TutorialVideo & {
  action: string;
  url: string;
  proxy: boolean;
};

// 来源：训练动作B站教学索引.html（47 条，B 站），只收录计划词表用得到的条目。
const videoIndex: Record<string, Omit<TutorialVideo, "bvid">> = {
  BV1X2421P7TL: { name: "哑铃深蹲（高脚杯式）", author: "凯圣王", duration: "5:50" },
  BV1ij411H773: { name: "哑铃划船", author: "凯圣王", duration: "8:12" },
  BV1q7411v7My: { name: "哑铃推举", author: "FE健身干货百科书", duration: "5:12" },
  BV1AbdgBzE7Y: { name: "哑铃硬拉", author: "Fitvely硕气欧巴", duration: "6:22" },
  BV1rd4y1p7Zi: { name: "哑铃弓步", author: "ALEX健身频道", duration: "10:03" },
  BV1ZM411J7Rq: { name: "哑铃俯身划船", author: "ALEX健身频道", duration: "8:55" },
  BV1FU9LB5EGf: { name: "杠铃深蹲", author: "小崔的健身笔记", duration: "3:46" },
  BV1wg4y1j7dk: { name: "杠铃罗马尼亚硬拉", author: "ALEX健身频道", duration: "9:13" },
  BV17Y4y1Q7PJ: { name: "杠铃划船", author: "ALEX健身频道", duration: "8:49" },
  BV12wZPY3Et2: { name: "壶铃摆荡", author: "沈壮壮呀", duration: "2:14" },
  BV1TT4y1p7YR: { name: "壶铃高脚杯深蹲", author: "凯圣王", duration: "8:16" },
  BV1U3411T73X: { name: "壶铃单臂划船", author: "江郎才进1990", duration: "1:50" },
  BV1XF411h7yj: { name: "弹力带深蹲", author: "兔兔姐28", duration: "10:10" },
  BV1s54y1a7n8: { name: "弹力带划船（站姿/坐姿）", author: "兔兔姐28", duration: "9:25" },
  BV1Sz4y1y7Fq: { name: "弹力带推举", author: "兔兔姐28", duration: "9:45" },
  BV1AxA3eiE86: { name: "弹力带面拉", author: "烧毁一切就是美", duration: "5:30" },
  BV1JS4y1U7PC: { name: "弹力带俯卧撑", author: "UP健身", duration: "2:43" },
  BV1hb4y127SG: { name: "引体向上（辅助入门）", author: "孙婧琪", duration: "4:33" },
  BV1ePcFzCErg: { name: "悬垂挂杠", author: "ACE宋健鹏", duration: "7:32" },
  BV12M411L7k8: { name: "保加利亚分腿蹲", author: "ALEX健身频道", duration: "9:01" },
  BV14M411D7Xf: { name: "单腿登凳（上台阶）", author: "李小鱼Wellness", duration: "8:18" },
  BV1FB4y137gi: { name: "徒手深蹲", author: "卓叔增重", duration: "9:33" },
  BV1pN4y157rD: { name: "跪姿俯卧撑", author: "小五聊运动", duration: "2:35" },
  BV1Jg4y1z7Nm: { name: "臀桥", author: "猫叔慢跑", duration: "10:45" },
  BV1Q34y1j79r: { name: "平板支撑", author: "Gandy__", duration: "4:32" },
  BV1Cg4y1q7rX: { name: "跑步机快走", author: "ihuke2018", duration: "4:40" },
  BV1dehmzWEaC: { name: "跑步机间歇", author: "曼巴yelomamba", duration: "5:27" },
  BV15yG1zPETr: { name: "动感单车", author: "曼巴yelomamba", duration: "4:45" },
  BV1F5411w7Bi: { name: "跳绳", author: "麦斯跳绳", duration: "4:45" },
  BV1xe411p77A: { name: "快走", author: "Erin在新西兰", duration: "3:46" },
  BV1Va1fBvEKJ: { name: "轻快走", author: "草莓味鸡胸肉", duration: "21:13" },
  BV18b4y1p7tu: { name: "原地走", author: "安心塑形", duration: "8:13" },
  BV1kJ411u7jW: { name: "低冲击开合步", author: "Nina尉", duration: "1:11" },
  BV1vu411e7fC: { name: "肩颈拉伸", author: "范李猿", duration: "12:45" },
  BV1YX4y1K7HC: { name: "髋部拉伸", author: "一拳超人张正阳", duration: "6:11" },
  BV1tW41127uN: { name: "小腿拉伸", author: "瑜伽小队长", duration: "4:26" },
  BV1g94y1K7HK: { name: "肩颈绕环", author: "Mia杨悠", duration: "10:51" },
  BV1MFzhBwE1B: { name: "小腿放松", author: "ALEX健身频道", duration: "7:02" },
  BV1dU4y1X7om: { name: "轻松走", author: "海洋饼干Sophie", duration: "14:56" },
  BV1gf4y1S73Z: { name: "慢呼吸", author: "Yoyo孙佳祺", duration: "10:05" },
  BV1sx41137qi: { name: "睡前拉伸", author: "周六野Zoey", duration: "7:38" },
};

type PlanLink = { bvid: string; proxy?: boolean };

const planLinks: Record<string, PlanLink> = {
  哑铃深蹲: { bvid: "BV1X2421P7TL" },
  高脚杯深蹲: { bvid: "BV1TT4y1p7YR" },
  弹力带深蹲: { bvid: "BV1XF411h7yj" },
  椅子深蹲: { bvid: "BV1FB4y137gi", proxy: true },
  杠铃深蹲: { bvid: "BV1FU9LB5EGf" },
  壶铃摆荡: { bvid: "BV12wZPY3Et2" },
  哑铃硬拉: { bvid: "BV1AbdgBzE7Y" },
  罗马尼亚硬拉: { bvid: "BV1wg4y1j7dk" },
  哑铃划船: { bvid: "BV1ij411H773" },
  俯身划船: { bvid: "BV1ZM411J7Rq" },
  杠铃划船: { bvid: "BV17Y4y1Q7PJ" },
  单臂划船: { bvid: "BV1U3411T73X" },
  划船: { bvid: "BV1s54y1a7n8" },
  弹力带划船: { bvid: "BV1s54y1a7n8" },
  毛巾划船: { bvid: "BV1s54y1a7n8", proxy: true },
  反向划船: { bvid: "BV1s54y1a7n8", proxy: true },
  哑铃推举: { bvid: "BV1q7411v7My" },
  推举: { bvid: "BV1Sz4y1y7Fq" },
  面拉: { bvid: "BV1AxA3eiE86" },
  俯卧撑: { bvid: "BV1JS4y1U7PC", proxy: true },
  引体向上: { bvid: "BV1hb4y127SG" },
  悬垂举腿: { bvid: "BV1ePcFzCErg", proxy: true },
  弓步: { bvid: "BV1rd4y1p7Zi" },
  保加利亚分腿蹲: { bvid: "BV12M411L7k8" },
  登凳: { bvid: "BV14M411D7Xf" },
  上斜俯卧撑: { bvid: "BV1pN4y157rD", proxy: true },
  墙面俯卧撑: { bvid: "BV1pN4y157rD", proxy: true },
  臀桥: { bvid: "BV1Jg4y1z7Nm" },
  死虫: { bvid: "BV1Q34y1j79r", proxy: true },
  平板支撑: { bvid: "BV1Q34y1j79r" },
  肩颈: { bvid: "BV1vu411e7fC" },
  髋部: { bvid: "BV1YX4y1K7HC" },
  小腿拉伸: { bvid: "BV1tW41127uN" },
  肩颈绕环: { bvid: "BV1g94y1K7HK" },
  髋部拉伸: { bvid: "BV1YX4y1K7HC" },
  小腿放松: { bvid: "BV1MFzhBwE1B" },
  轻松走: { bvid: "BV1dU4y1X7om" },
  慢呼吸: { bvid: "BV1gf4y1S73Z" },
  睡前拉伸: { bvid: "BV1sx41137qi" },
};

const cardioLinks: Record<string, Array<{ action: string; bvid: string }>> = {
  跑步机快走: [{ action: "跑步机快走", bvid: "BV1Cg4y1q7rX" }],
  跑步机间歇: [{ action: "跑步机间歇", bvid: "BV1dehmzWEaC" }],
  动感单车: [{ action: "动感单车", bvid: "BV15yG1zPETr" }],
  跳绳间歇: [{ action: "跳绳", bvid: "BV1F5411w7Bi" }],
  快走: [{ action: "快走", bvid: "BV1xe411p77A" }],
  轻快走: [{ action: "轻快走", bvid: "BV1Va1fBvEKJ" }],
  室内有氧: [
    { action: "原地走", bvid: "BV18b4y1p7tu" },
    { action: "低冲击开合步", bvid: "BV1kJ411u7jW" },
  ],
};

function toTutorial(action: string, bvid: string, proxy = false): SessionTutorial | null {
  const video = videoIndex[bvid];
  if (!video) return null;
  return {
    action,
    ...video,
    bvid,
    url: `https://www.bilibili.com/video/${bvid}`,
    proxy,
  };
}

export function sessionTutorials(session: Pick<SpaceSession, "title" | "focus" | "tone">): SessionTutorial[] {
  if (session.tone === "cardio") {
    return (cardioLinks[session.title] ?? [])
      .map((item) => toTutorial(item.action, item.bvid))
      .filter((item): item is SessionTutorial => item !== null);
  }
  return session.focus
    .split("·")
    .map((token) => token.trim())
    .filter(Boolean)
    .flatMap((action) => {
      const link = planLinks[action];
      if (!link) return [];
      const tutorial = toTutorial(action, link.bvid, link.proxy);
      return tutorial ? [tutorial] : [];
    });
}
