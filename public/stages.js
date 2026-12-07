// 屋子长到第几步（从 room-model.js 搬出来，三维那边和服务器那边（house_look 的平面图）都要用，这里不能引 three）。
// 屋子怎么长（Qi 12/01 的规划图）。房间：CO 书房 [0,0]，CI 东 [1,0]，CII 东南 [1,-1]，CIII 南 [0,-1] 户外平台。
// 每一步：有哪些房间、哪几面墙（拿掉的墙两间打通）、哪一块屋顶和草皮（一步一块，越来越大）、花池（攒着，一步多一个）。
export const CELL = { O: [0, 0], I: [1, 0], II: [1, -1], III: [0, -1] };
export const FLOOR = { O: 'C_O_FLOOR', I: 'C_I_FLOOR', II: 'C_II_FLOOR', III: 'C_III_OutdoorWoodenFlooring' };
export const STAGES = [
  { rooms: ['O'], roof: 'C_O_ROOF', site: 'SITE_CO', ponds: ['CO'],
    walls: ['C_O_WALL_S_WN', 'C_O_WALL_N_DR', 'C_O_WALL_E_PL', 'C_O_WALL_W_PL'] },
  { rooms: ['O', 'I'], roof: 'C_I_ROOF', site: 'SITE_CI', ponds: ['CO', 'CI'],
    walls: ['C_O_WALL_S_WN', 'C_O_WALL_N_DR', 'C_O_WALL_W_PL', 'C_I_WALL_S_PL', 'C_I_WALL_N_PL', 'C_I_WALL_E_WN'] },
  { rooms: ['O', 'I', 'II'], roof: 'C_II_ROOF', site: 'SITE_CII', ponds: ['CO', 'CI', 'CII'],
    walls: ['C_O_WALL_S_WN', 'C_O_WALL_N_DR', 'C_O_WALL_W_PL', 'C_I_WALL_N_PL', 'C_I_WALL_E_WN', 'C_II_WALL_S_WN', 'C_II_WALL_E_PL', 'C_II_WALL_W_PL'] },
  { rooms: ['O', 'I', 'II', 'III'], roof: 'C_II_ROOF', site: 'SITE_CII', ponds: ['CO', 'CI', 'CII'],
    walls: ['C_O_WALL_S_WN', 'C_O_WALL_N_DR', 'C_O_WALL_W_PL', 'C_I_WALL_N_PL', 'C_I_WALL_E_WN', 'C_II_WALL_S_WN', 'C_II_WALL_E_PL', 'C_III_WALL_E_DR'] },
];
export const stageOf = n => STAGES[Math.min(STAGES.length, Math.max(1, n || 1)) - 1];
