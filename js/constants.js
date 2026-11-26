/**
 * IMU Human Posture Recognition System
 * Constants, Posture Definitions & Translation Dictionaries
 * Configured for Clinical/Biomechanical Postures (SA1-SA6, DA1-DA6, ADJUST, LEAN_LEFT, LEAN_RIGHT, LEAN_BACK)
 * Supported Languages: English (en - default) & Korean (ko)
 */

const THEMES = {
  LIGHT: 'light',
  DARK: 'dark'
};

const POSTURE_TYPES = {
  STANDING: 'STANDING',
  WAIST_BENT_45: 'WAIST_BENT_45',
  WAIST_BENT_90: 'WAIST_BENT_90',
  FULL_SQUAT: 'FULL_SQUAT',
  ADJUST: 'ADJUST',
  LEAN_LEFT: 'LEAN_LEFT',
  LEAN_RIGHT: 'LEAN_RIGHT',
  LEAN_BACK: 'LEAN_BACK',
  LEAN_BACK_LEFT: 'LEAN_LEFT',
  LEAN_BACK_RIGHT: 'LEAN_RIGHT'
};

const POSTURE_CONFIGS = {
  STANDING: {
    labelEn: 'Standing Upright',
    labelKo: '서 있는 상태',
    tagEn: 'Ergonomic Standing Posture',
    tagKo: '바른 기립 자세',
    descEn: 'Natural upright spine, body weight evenly distributed across both feet.',
    descKo: '척추가 자연스럽게 정렬되고 양발에 체중이 균등하게 분산된 상태입니다.',
    image: 'assets/postures/standing.jpg?v=3.0',
    badgeClassLight: 'bg-emerald-50 text-emerald-700 border-emerald-300',
    badgeClassDark: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40',
    tagClassLight: 'bg-emerald-50 text-emerald-700 border-emerald-300',
    tagClassDark: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    icon: 'user'
  },
  WAIST_BENT_45: {
    labelEn: 'Waist Bent 45°',
    labelKo: '허리를 45도 구부린 상태',
    tagEn: 'Moderate Lumbar Flexion 45°',
    tagKo: '요추 45도 굴곡 상태',
    descEn: 'Upper body bent forward ~45°. Minimize prolonged flexion to reduce lumbar disc compression.',
    descKo: '상체가 약 45도 숙여진 상태로, 요추 디스크 압박을 줄이기 위해 장시간 유지를 피해야 합니다.',
    image: 'assets/postures/waist_bent_45.jpg?v=3.0',
    badgeClassLight: 'bg-amber-50 text-amber-700 border-amber-300',
    badgeClassDark: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
    tagClassLight: 'bg-amber-50 text-amber-700 border-amber-300',
    tagClassDark: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    dotColor: 'bg-amber-500',
    icon: 'arrow-down-right'
  },
  WAIST_BENT_90: {
    labelEn: 'Waist Bent 90°',
    labelKo: '허리를 90도 구부린 상태',
    tagEn: 'Deep Stooping 90° (High Lumbar Load)',
    tagKo: '허리 90도 깊은 굴곡 (고부하)',
    descEn: 'Upper body bent at 90° parallel to ground. Maximum torque and strain on lumbar spine discs.',
    descKo: '상체가 바닥과 평행하게 90도 숙여진 상태로, 요추 디스크에 최대 하중이 가해집니다.',
    image: 'assets/postures/waist_bent_90.jpg?v=3.0',
    badgeClassLight: 'bg-red-50 text-red-700 border-red-300',
    badgeClassDark: 'bg-red-500/20 text-red-400 border-red-500/40',
    tagClassLight: 'bg-red-50 text-red-700 border-red-300',
    tagClassDark: 'bg-red-500/15 text-red-400 border-red-500/30',
    dotColor: 'bg-red-500',
    icon: 'corner-down-right'
  },
  FULL_SQUAT: {
    labelEn: 'Full Deep Squat',
    labelKo: '완전히 앉은 상태',
    tagEn: 'Deep Functional Squat',
    tagKo: '완전 딥 스쿼트 자세',
    descEn: 'Hips lowered to or below knee level, deep knee flexion with low stable center of gravity.',
    descKo: '엉덩이가 무릎 이하로 내려간 깊은 앉기 자세로 무게중심이 낮아진 안정된 상태입니다.',
    image: 'assets/postures/full_squat.jpg?v=3.0',
    badgeClassLight: 'bg-cyan-50 text-cyan-700 border-cyan-300',
    badgeClassDark: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40',
    tagClassLight: 'bg-cyan-50 text-cyan-700 border-cyan-300',
    tagClassDark: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
    dotColor: 'bg-cyan-500',
    icon: 'arrow-down-circle'
  },
  ADJUST: {
    labelEn: 'Moving / Adjusting (ADJUST)',
    labelKo: '자세 조정 / 이동 중 (ADJUST)',
    tagEn: 'Dynamic Body Motion / Posture Adjustment',
    tagKo: '동적 신체 동작 / 자세 전환',
    descEn: 'Body in dynamic motion, gait transition, or posture adjustment.',
    descKo: '신체가 걷기, 보행 전환 또는 자세를 조정하는 동적 동작 중입니다.',
    image: 'assets/postures/adjust.jpg?v=3.0',
    badgeClassLight: 'bg-indigo-50 text-indigo-700 border-indigo-300',
    badgeClassDark: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40',
    tagClassLight: 'bg-indigo-50 text-indigo-700 border-indigo-300',
    tagClassDark: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
    dotColor: 'bg-indigo-500',
    icon: 'activity'
  },
  LEAN_LEFT: {
    labelEn: 'Leaning Left (LEAN_LEFT)',
    labelKo: '왼쪽으로 기울임 (LEAN_LEFT)',
    tagEn: 'Spine Lateral Flexion Left',
    tagKo: '좌측 측면 굴곡',
    descEn: 'Upper body leaning laterally to the left side, center of gravity shifted left.',
    descKo: '상체가 왼쪽으로 기울어져 무게중심이 좌측으로 이동한 상태입니다.',
    image: 'assets/postures/lean_left.jpg?v=3.2',
    badgeClassLight: 'bg-purple-50 text-purple-700 border-purple-300',
    badgeClassDark: 'bg-purple-500/20 text-purple-400 border-purple-500/40',
    tagClassLight: 'bg-purple-50 text-purple-700 border-purple-300',
    tagClassDark: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
    dotColor: 'bg-purple-500',
    icon: 'arrow-up-left'
  },
  LEAN_RIGHT: {
    labelEn: 'Leaning Right (LEAN_RIGHT)',
    labelKo: '오른쪽으로 기울임 (LEAN_RIGHT)',
    tagEn: 'Spine Lateral Flexion Right',
    tagKo: '우측 측면 굴곡',
    descEn: 'Upper body leaning laterally to the right side, center of gravity shifted right.',
    descKo: '상체가 오른쪽으로 기울어져 무게중심이 우측으로 이동한 상태입니다.',
    image: 'assets/postures/lean_right.jpg?v=3.2',
    badgeClassLight: 'bg-pink-50 text-pink-700 border-pink-300',
    badgeClassDark: 'bg-pink-500/20 text-pink-400 border-pink-500/40',
    tagClassLight: 'bg-pink-50 text-pink-700 border-pink-300',
    tagClassDark: 'bg-pink-500/15 text-pink-400 border-pink-500/30',
    dotColor: 'bg-pink-500',
    icon: 'arrow-up-right'
  },
  LEAN_BACK_LEFT: {
    labelEn: 'Leaning Left (LEAN_LEFT)',
    labelKo: '왼쪽으로 기울임 (LEAN_LEFT)',
    tagEn: 'Spine Lateral Flexion Left',
    tagKo: '좌측 측면 굴곡',
    descEn: 'Upper body leaning laterally to the left side, center of gravity shifted left.',
    descKo: '상체가 왼쪽으로 기울어져 무게중심이 좌측으로 이동한 상태입니다.',
    image: 'assets/postures/lean_left.jpg?v=3.2',
    badgeClassLight: 'bg-purple-50 text-purple-700 border-purple-300',
    badgeClassDark: 'bg-purple-500/20 text-purple-400 border-purple-500/40',
    tagClassLight: 'bg-purple-50 text-purple-700 border-purple-300',
    tagClassDark: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
    dotColor: 'bg-purple-500',
    icon: 'arrow-up-left'
  },
  LEAN_BACK_RIGHT: {
    labelEn: 'Leaning Right (LEAN_RIGHT)',
    labelKo: '오른쪽으로 기울임 (LEAN_RIGHT)',
    tagEn: 'Spine Lateral Flexion Right',
    tagKo: '우측 측면 굴곡',
    descEn: 'Upper body leaning laterally to the right side, center of gravity shifted right.',
    descKo: '상체가 오른쪽으로 기울어져 무게중심이 우측으로 이동한 상태입니다.',
    image: 'assets/postures/lean_right.jpg?v=3.2',
    badgeClassLight: 'bg-pink-50 text-pink-700 border-pink-300',
    badgeClassDark: 'bg-pink-500/20 text-pink-400 border-pink-500/40',
    tagClassLight: 'bg-pink-50 text-pink-700 border-pink-300',
    tagClassDark: 'bg-pink-500/15 text-pink-400 border-pink-500/30',
    dotColor: 'bg-pink-500',
    icon: 'arrow-up-right'
  },
  LEAN_BACK: {
    labelEn: 'Leaning Backwards (LEAN_BACK)',
    labelKo: '뒤로 기울임 (LEAN_BACK)',
    tagEn: 'Lumbar Extension / Backward Tilt',
    tagKo: '요추 신전 / 후방 기울임',
    descEn: 'Upper body tilted backwards beyond neutral balance axis, fall risk warning.',
    descKo: '상체가 기준 축을 넘어 뒤로 기울어진 상태로 낙상 위험에 주의해야 합니다.',
    image: 'assets/postures/lean_back.jpg?v=3.0',
    badgeClassLight: 'bg-rose-50 text-rose-700 border-rose-300',
    badgeClassDark: 'bg-rose-500/20 text-rose-400 border-rose-500/40',
    tagClassLight: 'bg-rose-50 text-rose-700 border-rose-300',
    tagClassDark: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    dotColor: 'bg-rose-500',
    icon: 'arrow-down-left'
  },
  UNKNOWN: {
    labelEn: 'Analyzing Posture...',
    labelKo: '자세 분석 중...',
    tagEn: 'Analyzing Biomechanical Stream...',
    tagKo: '생체역학 스트림 분석 중...',
    descEn: 'Device is analyzing or posture is outside recognized protocol (SA1-SA6, DA1-DA6, ADJUST).',
    descKo: '기기가 자세를 분석 중이거나 표준 프로토콜 외의 동작입니다.',
    image: 'assets/postures/standing.jpg?v=3.0',
    badgeClassLight: 'bg-amber-50 text-amber-700 border-amber-300',
    badgeClassDark: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
    tagClassLight: 'bg-amber-50 text-amber-700 border-amber-300',
    tagClassDark: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    dotColor: 'bg-amber-500',
    icon: 'loader-2'
  }
};

// Recognized Subject Action codes from IMU_Research.pptx (Slide 6 & Slide 7) plus ADJUST (moving/adjusting)
const VALID_DEVICE_ACTIONS = [
  'SA1', 'SA2', 'SA3', 'SA4', 'SA5', 'SA6',
  'DA1', 'DA2', 'DA3', 'DA4', 'DA5', 'DA6',
  'ADJUST',
  'LEAN_LEFT',
  'LEAN_RIGHT',
  'LEAN_BACK',
  'LEAN_BACK_LEFT',
  'LEAN_BACK_RIGHT'
];

// Aliases mapped directly from IMU_Research.pptx (Slide 6 & Slide 7)
POSTURE_CONFIGS.SA1 = { ...POSTURE_CONFIGS.STANDING, labelEn: 'Standing (SA1)', labelKo: '서 있는 상태 (SA1)' };
POSTURE_CONFIGS.SA2 = { ...POSTURE_CONFIGS.STANDING, labelEn: 'Standing Arms Raised (SA2)', labelKo: '서서 손 올림 (SA2)' };
POSTURE_CONFIGS.SA3 = { ...POSTURE_CONFIGS.WAIST_BENT_45, labelEn: 'Waist Bent 45° (SA3)', labelKo: '허리를 45도 구부린 상태 (SA3)' };
POSTURE_CONFIGS.SA4 = { ...POSTURE_CONFIGS.WAIST_BENT_90, labelEn: 'Waist Bent 90° (SA4)', labelKo: '허리를 90도 구부린 상태 (SA4)' };
POSTURE_CONFIGS.SA5 = { ...POSTURE_CONFIGS.FULL_SQUAT, labelEn: 'Full Squat (SA5)', labelKo: '완전히 앉은 상태 (SA5)' };
POSTURE_CONFIGS.SA6 = { ...POSTURE_CONFIGS.FULL_SQUAT, labelEn: 'Squat Arms Raised (SA6)', labelKo: '완전히 앉아 손 올림 (SA6)' };

POSTURE_CONFIGS.DA1 = { ...POSTURE_CONFIGS.STANDING, labelEn: 'Standing Turn 180° (DA1)', labelKo: '서서 180도 회전 (DA1)' };
POSTURE_CONFIGS.DA2 = { ...POSTURE_CONFIGS.WAIST_BENT_45, labelEn: 'Waist Bending 45° (DA2)', labelKo: '허리 45도 구부리기 (DA2)' };
POSTURE_CONFIGS.DA3 = { ...POSTURE_CONFIGS.FULL_SQUAT, labelEn: 'Squatting Down (DA3)', labelKo: '완전히 앉기 (DA3)' };
POSTURE_CONFIGS.DA4 = { ...POSTURE_CONFIGS.STANDING, labelEn: 'Standing Up (DA4)', labelKo: '일어서기 (DA4)' };
POSTURE_CONFIGS.DA5 = { ...POSTURE_CONFIGS.WAIST_BENT_45, labelEn: 'Waist Unbending 45° (DA5)', labelKo: '허리 45도 펴기 (DA5)' };
POSTURE_CONFIGS.DA6 = { ...POSTURE_CONFIGS.FULL_SQUAT, labelEn: 'Squatting Turn 180° (DA6)', labelKo: '앉아서 180도 회전 (DA6)' };

// Lowercase aliases for convenience
POSTURE_CONFIGS.adjust = POSTURE_CONFIGS.ADJUST;
POSTURE_CONFIGS.lean_left = POSTURE_CONFIGS.LEAN_LEFT;
POSTURE_CONFIGS.lean_right = POSTURE_CONFIGS.LEAN_RIGHT;
POSTURE_CONFIGS['LEAN LEFT'] = POSTURE_CONFIGS.LEAN_LEFT;
POSTURE_CONFIGS['LEAN RIGHT'] = POSTURE_CONFIGS.LEAN_RIGHT;
POSTURE_CONFIGS.lean_back_left = POSTURE_CONFIGS.LEAN_LEFT;
POSTURE_CONFIGS.lean_back_right = POSTURE_CONFIGS.LEAN_RIGHT;
POSTURE_CONFIGS['LEAN BACK LEFT'] = POSTURE_CONFIGS.LEAN_LEFT;
POSTURE_CONFIGS['LEAN BACK RIGHT'] = POSTURE_CONFIGS.LEAN_RIGHT;
POSTURE_CONFIGS.lean_back = POSTURE_CONFIGS.LEAN_BACK;
POSTURE_CONFIGS['LEAN BACK'] = POSTURE_CONFIGS.LEAN_BACK;
POSTURE_CONFIGS.WALKING = POSTURE_CONFIGS.ADJUST;
POSTURE_CONFIGS.walking = POSTURE_CONFIGS.ADJUST;
POSTURE_CONFIGS.standing = POSTURE_CONFIGS.STANDING;
POSTURE_CONFIGS.waist_bent_45 = POSTURE_CONFIGS.WAIST_BENT_45;
POSTURE_CONFIGS.waist_bent_90 = POSTURE_CONFIGS.WAIST_BENT_90;
POSTURE_CONFIGS.full_squat = POSTURE_CONFIGS.FULL_SQUAT;
POSTURE_CONFIGS.sa1 = POSTURE_CONFIGS.SA1;
POSTURE_CONFIGS.sa2 = POSTURE_CONFIGS.SA2;
POSTURE_CONFIGS.sa3 = POSTURE_CONFIGS.SA3;
POSTURE_CONFIGS.sa4 = POSTURE_CONFIGS.SA4;
POSTURE_CONFIGS.sa5 = POSTURE_CONFIGS.SA5;
POSTURE_CONFIGS.sa6 = POSTURE_CONFIGS.SA6;

const TRANSLATIONS = {
  en: {
    appTitle: 'IMU POSTURE RECOGNITION SYSTEM',
    appSubtitle: 'Real-time IMU wearable sensor posture recognition demo result',
    waitingDevice: 'Disconnected',
    portReady: 'Port 3000 Ready',
    portWaiting: 'Waiting for Socket (Port 3000)...',
    portDisconnected: 'Port 3000 Disconnected',
    disconnected: 'Disconnected',
    reconnecting: 'Reconnecting...',
    socketIpLabel: 'Socket IP:',
    deviceIpLabel: 'Device IP:',
    selectDevice: 'Select Device',
    noDevices: 'No Devices',
    devicesCountUnit: 'dev',
    protocolLabel: 'Protocol:',
    viewLog: 'View Log',
    noConnection: 'Disconnected',
    currentPostureLabel: 'Current Posture',
    confidenceLabel: 'Confidence:',
    cpsSub: 'Pulse / sec (Pulse rate)',
    doserateSub: 'Real-time dose rate (μSv/h)',
    neutronSub: 'Neutron flux rate (cps)',
    postureResultTitle: 'DEVICE POSTURE RECOGNITION RESULT',
    deviceActionLabel: 'Device Action:',
    showDetail: 'Show Detail',
    standbyTitle: 'Device Disconnected (Standby)',
    standbyDesc: 'Device connection lost. Connect device to Port 3000 or use the simulator below.',
    analyzingTitle: 'Analyzing posture...',
    analyzingDesc: 'Device is analyzing posture or action is outside recognized protocol.',
    simPresetsTitle: 'Device Posture Simulator',
    simPresetsSubtitle: 'Manual preset triggers & auto demo',
    showSimulator: 'Show Simulator',
    hideSimulator: 'Hide Simulator',
    autoDemo: 'Auto Demo',
    autoDemoRunning: 'Auto Playing...',
    presetStanding: 'Standing',
    presetBent45: 'Waist Bent 45°',
    presetBent90: 'Waist Bent 90°',
    presetSquat: 'Full Squat',
    presetAdjust: 'Moving / Adjust',
    presetLeanLeft: 'Lean Left',
    presetLeanRight: 'Lean Right',
    presetLeanBack: 'Lean Back',
    socketLogsTitle: 'REAL-TIME SOCKET TELEMETRY LOGS',
    socketLogsSubtitle: 'Packets captured via Raw TCP Gateway (Port 3000) & WebSocket',
    clearLogs: 'Clear Logs',
    showLogs: 'View Logs',
    hideLogs: 'Hide Logs',
    waitingPackets: 'Waiting for socket data packets from device...',
    logAutoScroll: 'Auto-scroll to latest',
    pause: 'Pause',
    resume: 'Resume',
    copyRaw: 'Copy Raw',
    copied: 'Copied!',
    maxEntries: 'Max displayed: 100 entries',
    fallTitle: 'EMERGENCY FALL DETECTED!',
    fallDesc: 'System detected sudden high impact acceleration followed by zero movement.',
    fallSosCountdown: 'Automatic SOS signal in:',
    seconds: 'seconds...',
    fallDismiss: "I'm OK, Dismiss Alarm",
    packetsUnit: 'packets',
    langBtn: 'KO'
  },
  ko: {
    appTitle: 'IMU 자세 인식 시스템',
    appSubtitle: '웨어러블 IMU 센서 기반 실시간 자세 인식 시스템',
    waitingDevice: '기기 연결 끊김',
    portReady: '포트 3000 준비됨',
    portWaiting: '소켓 연결 대기 중 (포트 3000)...',
    portDisconnected: '포트 3000 연결 끊김',
    disconnected: '연결 끊김',
    reconnecting: '재연결 중...',
    socketIpLabel: '소켓 IP:',
    deviceIpLabel: '기기 IP:',
    selectDevice: '기기 선택',
    noDevices: '연결된 기기 없음',
    devicesCountUnit: '대',
    protocolLabel: '프로토콜:',
    viewLog: '로그 보기',
    noConnection: '연결 끊김',
    currentPostureLabel: '현재 자세',
    confidenceLabel: '신뢰도:',
    cpsSub: '초당 펄스 수 (CPS)',
    doserateSub: '실시간 방사선 선량률 (μSv/h)',
    neutronSub: '중성자 선속률 (cps)',
    postureResultTitle: '기기 자세 인식 결과',
    deviceActionLabel: '기기 액션:',
    showDetail: '상세 표시',
    standbyTitle: '기기 연결 끊김 (대기 중)',
    standbyDesc: '기기와의 연결이 끊어졌습니다. 포트 3000으로 기기를 다시 연결하거나 아래 시뮬레이터를 사용하세요.',
    analyzingTitle: '자세 분석 중...',
    analyzingDesc: '기기가 자세를 분석 중이거나 표준 프로토콜 외의 동작입니다.',
    simPresetsTitle: '기기 자세 시뮬레이터',
    simPresetsSubtitle: '수동 자세 트리거 및 자동 데모',
    showSimulator: '시뮬레이터 보기',
    hideSimulator: '시뮬레이터 숨기기',
    autoDemo: '자동 변경',
    autoDemoRunning: '자동 실행 중...',
    presetStanding: '서 있는 상태',
    presetBent45: '허리 45도 구부림',
    presetBent90: '허리 90도 구부림',
    presetSquat: '완전히 앉기',
    presetAdjust: '자세 조정 / 이동',
    presetLeanLeft: '왼쪽으로 기울임',
    presetLeanRight: '오른쪽으로 기울임',
    presetLeanBack: '뒤로 기울임',
    socketLogsTitle: '실시간 소켓 데이터 로그',
    socketLogsSubtitle: 'Raw TCP 게이트웨이 (포트 3000) 및 웹소켓 수신 패킷',
    clearLogs: '로그 지우기',
    showLogs: '로그 보기',
    hideLogs: '로그 숨기기',
    waitingPackets: '기기로부터 소켓 데이터 수신 대기 중...',
    logAutoScroll: '최신 로그로 자동 스크롤',
    pause: '일시정지',
    resume: '계속',
    copyRaw: '원시 데이터 복사',
    copied: '복사됨!',
    maxEntries: '최대 표시: 100개',
    fallTitle: '응급 낙상 감지!',
    fallDesc: '강한 충격 후 움직임이 없는 상태가 감지되었습니다.',
    fallSosCountdown: 'SOS 자동 발송까지:',
    seconds: '초...',
    fallDismiss: '괜찮습니다, 알람 해제',
    packetsUnit: '개',
    langBtn: 'EN'
  }
};

// Bind to window global for script tag execution
if (typeof window !== 'undefined') {
  window.THEMES = THEMES;
  window.POSTURE_TYPES = POSTURE_TYPES;
  window.POSTURE_CONFIGS = POSTURE_CONFIGS;
  window.TRANSLATIONS = TRANSLATIONS;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    THEMES,
    POSTURE_TYPES,
    POSTURE_CONFIGS,
    TRANSLATIONS
  };
}
