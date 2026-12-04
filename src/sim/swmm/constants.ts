// Koder fra swmm5.h i EPA SWMM 5.2

export const SwmmObject = {
  Gage: 0,
  Subcatch: 1,
  Node: 2,
  Link: 3,
  System: 100,
} as const;

export const SwmmProperty = {
  GageRainfall: 100,

  SubcatchArea: 200,
  SubcatchRainfall: 202,
  SubcatchRunoff: 205,

  NodeType: 300,
  NodeElev: 301,
  NodeMaxDepth: 302,
  NodeDepth: 303,
  NodeHead: 304,
  NodeVolume: 305,
  NodeLatFlow: 306,
  NodeInflow: 307,
  NodeOverflow: 308,

  LinkType: 400,
  LinkLength: 403,
  LinkSlope: 404,
  LinkFullDepth: 405,
  LinkFullFlow: 406,
  LinkSetting: 407,
  LinkFlow: 410,
  LinkDepth: 411,
  LinkVelocity: 412,

  StartDate: 0,
  CurrentDate: 1,
  ElapsedTime: 2,
  RouteStep: 3,
  ReportStep: 5,
  TotalSteps: 6,
  NoReport: 7,
  FlowUnits: 8,
} as const;
