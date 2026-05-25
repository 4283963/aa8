const BRIDGE_URL = 'ws://localhost:8080/ws';
const BRIDGE_API = 'http://localhost:8080/api';

let scene, camera, renderer, controls;
let robotArm = {
    base: null,
    shoulder: null,
    arm: null,
    elbow: null,
    forearm: null,
    wrist: null,
    tool: null
};
let stoneGroup = {
    rough: null,
    safe: null
};
let trajectoryLine = null;
let toolPathLine = null;
let trajectoryPoints = [];
let currentPointIndex = 0;
let isAnimating = false;
let animationSpeed = 1.0;
let ws = null;
let animationId = null;
let collisionWarningEnabled = true;
let hasCollisionDetected = false;
let collisionCount = 0;

const CONFIG = {
    armLength: 1.5,
    forearmLength: 1.2,
    toolRadius: 0.15,
    stoneRadius: 2.5,
    shoulderHeight: 0.8
};

function init() {
    const container = document.getElementById('canvas-container');
    
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0a1a);
    scene.fog = new THREE.Fog(0x0a0a1a, 10, 50);
    
    camera = new THREE.PerspectiveCamera(
        60,
        container.clientWidth / container.clientHeight,
        0.1,
        1000
    );
    camera.position.set(5, 4, 6);
    
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 2;
    controls.maxDistance = 20;
    
    setupLights();
    createGround();
    createRobotArm();
    createStone();
    createTrajectoryHelpers();
    
    window.addEventListener('resize', onWindowResize);
    
    animate();
    
    log('系统初始化完成', 'info');
}

function setupLights() {
    const ambientLight = new THREE.AmbientLight(0x404050, 0.5);
    scene.add(ambientLight);
    
    const mainLight = new THREE.DirectionalLight(0xffffff, 0.8);
    mainLight.position.set(5, 10, 5);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 2048;
    mainLight.shadow.mapSize.height = 2048;
    scene.add(mainLight);
    
    const fillLight = new THREE.DirectionalLight(0x00d4ff, 0.3);
    fillLight.position.set(-5, 5, -5);
    scene.add(fillLight);
    
    const rimLight = new THREE.DirectionalLight(0xff6600, 0.2);
    rimLight.position.set(0, -5, 5);
    scene.add(rimLight);
    
    const pointLight = new THREE.PointLight(0x00d4ff, 0.5, 10);
    pointLight.position.set(0, 3, 0);
    scene.add(pointLight);
}

function createGround() {
    const gridHelper = new THREE.GridHelper(20, 40, 0x333366, 0x222244);
    gridHelper.position.y = -0.01;
    scene.add(gridHelper);
    
    const groundGeometry = new THREE.PlaneGeometry(20, 20);
    const groundMaterial = new THREE.MeshStandardMaterial({
        color: 0x151525,
        roughness: 0.9,
        metalness: 0.1
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);
}

function createRobotArm() {
    const armGroup = new THREE.Group();
    
    const baseGeometry = new THREE.CylinderGeometry(0.4, 0.5, 0.3, 32);
    const baseMaterial = new THREE.MeshStandardMaterial({
        color: 0x4488cc,
        roughness: 0.3,
        metalness: 0.7
    });
    robotArm.base = new THREE.Mesh(baseGeometry, baseMaterial);
    robotArm.base.position.y = 0.15;
    robotArm.base.castShadow = true;
    armGroup.add(robotArm.base);
    
    const pillarGeometry = new THREE.CylinderGeometry(0.15, 0.15, 0.5, 32);
    const pillarMaterial = new THREE.MeshStandardMaterial({
        color: 0x3377bb,
        roughness: 0.4,
        metalness: 0.6
    });
    const pillar = new THREE.Mesh(pillarGeometry, pillarMaterial);
    pillar.position.y = 0.55;
    pillar.castShadow = true;
    robotArm.base.add(pillar);
    
    const shoulderGeometry = new THREE.SphereGeometry(0.2, 32, 32);
    const shoulderMaterial = new THREE.MeshStandardMaterial({
        color: 0xff8800,
        roughness: 0.3,
        metalness: 0.7
    });
    robotArm.shoulder = new THREE.Mesh(shoulderGeometry, shoulderMaterial);
    robotArm.shoulder.position.y = 0.8;
    robotArm.shoulder.castShadow = true;
    pillar.add(robotArm.shoulder);
    
    const armGeometry = new THREE.BoxGeometry(0.15, CONFIG.armLength, 0.15);
    const armMaterial = new THREE.MeshStandardMaterial({
        color: 0x3377bb,
        roughness: 0.4,
        metalness: 0.6
    });
    robotArm.arm = new THREE.Mesh(armGeometry, armMaterial);
    robotArm.arm.position.y = CONFIG.armLength / 2;
    robotArm.arm.castShadow = true;
    robotArm.shoulder.add(robotArm.arm);
    
    const elbowGeometry = new THREE.SphereGeometry(0.15, 32, 32);
    const elbowMaterial = new THREE.MeshStandardMaterial({
        color: 0xff8800,
        roughness: 0.3,
        metalness: 0.7
    });
    robotArm.elbow = new THREE.Mesh(elbowGeometry, elbowMaterial);
    robotArm.elbow.position.y = CONFIG.armLength / 2;
    robotArm.elbow.castShadow = true;
    robotArm.arm.add(robotArm.elbow);
    
    const forearmGeometry = new THREE.BoxGeometry(0.12, CONFIG.forearmLength, 0.12);
    const forearmMaterial = new THREE.MeshStandardMaterial({
        color: 0x4488cc,
        roughness: 0.4,
        metalness: 0.6
    });
    robotArm.forearm = new THREE.Mesh(forearmGeometry, forearmMaterial);
    robotArm.forearm.position.y = CONFIG.forearmLength / 2;
    robotArm.forearm.castShadow = true;
    robotArm.elbow.add(robotArm.forearm);
    
    const wristGeometry = new THREE.SphereGeometry(0.1, 32, 32);
    const wristMaterial = new THREE.MeshStandardMaterial({
        color: 0xff8800,
        roughness: 0.3,
        metalness: 0.7
    });
    robotArm.wrist = new THREE.Mesh(wristGeometry, wristMaterial);
    robotArm.wrist.position.y = CONFIG.forearmLength / 2;
    robotArm.wrist.castShadow = true;
    robotArm.forearm.add(robotArm.wrist);
    
    const toolHolderGeometry = new THREE.CylinderGeometry(0.05, 0.08, 0.2, 32);
    const toolHolderMaterial = new THREE.MeshStandardMaterial({
        color: 0x555555,
        roughness: 0.3,
        metalness: 0.8
    });
    const toolHolder = new THREE.Mesh(toolHolderGeometry, toolHolderMaterial);
    toolHolder.position.y = 0.15;
    robotArm.wrist.add(toolHolder);
    
    const toolGeometry = new THREE.SphereGeometry(CONFIG.toolRadius, 32, 32);
    const toolMaterial = new THREE.MeshStandardMaterial({
        color: 0x00ffff,
        roughness: 0.1,
        metalness: 0.9,
        emissive: 0x004444,
        emissiveIntensity: 0.5
    });
    robotArm.tool = new THREE.Mesh(toolGeometry, toolMaterial);
    robotArm.tool.position.y = 0.3;
    robotArm.tool.castShadow = true;
    toolHolder.add(robotArm.tool);
    
    const toolGlowGeometry = new THREE.SphereGeometry(CONFIG.toolRadius * 1.5, 32, 32);
    const toolGlowMaterial = new THREE.MeshBasicMaterial({
        color: 0x00ffff,
        transparent: true,
        opacity: 0.2
    });
    const toolGlow = new THREE.Mesh(toolGlowGeometry, toolGlowMaterial);
    robotArm.tool.add(toolGlow);
    
    scene.add(armGroup);
    robotArm.group = armGroup;
    
    setRobotArmPose({ base: 0, shoulder: -45, elbow: 90, wrist: -45 });
}

function createStone() {
    stoneGroup.rough = createPointCloud(
        generateStonePoints(2.5, 0.3, 200),
        0x886644,
        0.08
    );
    scene.add(stoneGroup.rough);
    
    stoneGroup.safe = createPointCloud(
        generateStonePoints(1.8, 0.1, 200),
        0x00ff88,
        0.06
    );
    stoneGroup.safe.visible = true;
    scene.add(stoneGroup.safe);
    
    createWireframeStone();
}

function generateStonePoints(baseRadius, noise, count) {
    const points = [];
    for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        
        const r = baseRadius + noise * Math.sin(3 * theta) * Math.cos(2 * phi) + (Math.random() - 0.5) * 0.2;
        
        const x = r * Math.sin(phi) * Math.cos(theta);
        const y = r * Math.cos(phi);
        const z = r * Math.sin(phi) * Math.sin(theta);
        
        points.push(x, y, z);
    }
    return new Float32Array(points);
}

function createPointCloud(points, color, size) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    
    const material = new THREE.PointsMaterial({
        color: color,
        size: size,
        transparent: true,
        opacity: 0.7
    });
    
    return new THREE.Points(geometry, material);
}

function createWireframeStone() {
    const geometry = new THREE.IcosahedronGeometry(2.5, 2);
    const material = new THREE.MeshBasicMaterial({
        color: 0x665544,
        wireframe: true,
        transparent: true,
        opacity: 0.3
    });
    const wireframe = new THREE.Mesh(geometry, material);
    scene.add(wireframe);
    
    const safeGeometry = new THREE.IcosahedronGeometry(1.8, 2);
    const safeMaterial = new THREE.MeshBasicMaterial({
        color: 0x00ff88,
        wireframe: true,
        transparent: true,
        opacity: 0.2
    });
    const safeWireframe = new THREE.Mesh(safeGeometry, safeMaterial);
    scene.add(safeWireframe);
}

function createTrajectoryHelpers() {
    const lineMaterial = new THREE.LineDashedMaterial({
        color: 0x00d4ff,
        dashSize: 0.1,
        gapSize: 0.05,
        transparent: true,
        opacity: 0.8
    });
    
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0]), 3));
    trajectoryLine = new THREE.Line(lineGeometry, lineMaterial);
    scene.add(trajectoryLine);
    
    const pathMaterial = new THREE.LineBasicMaterial({
        color: 0xff8800,
        transparent: true,
        opacity: 0.6
    });
    
    const pathGeometry = new THREE.BufferGeometry();
    pathGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0]), 3));
    toolPathLine = new THREE.Line(pathGeometry, pathMaterial);
    scene.add(toolPathLine);
}

function updateTrajectoryLine() {
    if (trajectoryPoints.length === 0) return;
    
    const positions = [];
    for (const point of trajectoryPoints) {
        positions.push(point.x, point.y, point.z);
    }
    
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    
    trajectoryLine.geometry.dispose();
    trajectoryLine.geometry = geometry;
    trajectoryLine.computeLineDistances();
}

function setRobotArmPose(jointAngles) {
    if (robotArm.base) {
        robotArm.base.rotation.y = THREE.MathUtils.degToRad(jointAngles.base);
    }
    if (robotArm.shoulder) {
        robotArm.shoulder.rotation.x = THREE.MathUtils.degToRad(jointAngles.shoulder);
    }
    if (robotArm.elbow) {
        robotArm.elbow.rotation.x = THREE.MathUtils.degToRad(jointAngles.elbow);
    }
    if (robotArm.wrist) {
        robotArm.wrist.rotation.x = THREE.MathUtils.degToRad(jointAngles.wrist);
    }
    
    document.getElementById('joint-base').textContent = jointAngles.base.toFixed(1);
    document.getElementById('joint-shoulder').textContent = jointAngles.shoulder.toFixed(1);
    document.getElementById('joint-elbow').textContent = jointAngles.elbow.toFixed(1);
    document.getElementById('joint-wrist').textContent = jointAngles.wrist.toFixed(1);
}

function getToolTipWorldPosition() {
    if (!robotArm.tool) return new THREE.Vector3();
    
    const toolPos = new THREE.Vector3();
    robotArm.tool.getWorldPosition(toolPos);
    return toolPos;
}

function calculateJointAngles(targetPoint) {
    const targetX = targetPoint.x;
    const targetY = targetPoint.y;
    const targetZ = targetPoint.z;
    
    const baseRotation = Math.atan2(targetX, targetZ);
    
    const cosBase = Math.cos(baseRotation);
    const sinBase = Math.sin(baseRotation);
    
    const xInPlane = targetX * cosBase + targetZ * sinBase;
    const zInPlane = -targetX * sinBase + targetZ * cosBase;
    
    const shoulderHeight = CONFIG.shoulderHeight;
    const armLength = CONFIG.armLength;
    const forearmLength = CONFIG.forearmLength;
    
    const dX = xInPlane;
    const dY = targetY - shoulderHeight;
    
    const distance = Math.sqrt(dX * dX + dY * dY);
    const maxReach = armLength + forearmLength;
    
    const clampedDistance = Math.min(distance, maxReach * 0.95);
    
    let shoulderAngle = 0;
    let elbowAngle = 0;
    
    if (clampedDistance > 0.001) {
        try {
            const cosGamma = (armLength * armLength + forearmLength * forearmLength - clampedDistance * clampedDistance) /
                             (2 * armLength * forearmLength);
            elbowAngle = Math.acos(Math.max(-1, Math.min(1, cosGamma)));
            
            const cosAlpha = (armLength * armLength + clampedDistance * clampedDistance - forearmLength * forearmLength) /
                             (2 * armLength * clampedDistance);
            const alpha = Math.acos(Math.max(-1, Math.min(1, cosAlpha)));
            
            const phi = Math.atan2(dY, dX);
            
            shoulderAngle = phi - alpha;
        } catch (e) {
            console.error('角度计算错误:', e);
            shoulderAngle = Math.atan2(dY, dX);
            elbowAngle = Math.PI / 2;
        }
    }
    
    const wristAngle = -shoulderAngle - elbowAngle;
    
    return {
        base: THREE.MathUtils.radToDeg(baseRotation),
        shoulder: THREE.MathUtils.radToDeg(shoulderAngle),
        elbow: THREE.MathUtils.radToDeg(elbowAngle),
        wrist: THREE.MathUtils.radToDeg(wristAngle)
    };
}

function lerpAngle(current, target, t) {
    let diff = target - current;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    return current + diff * t;
}

function lerpJointAngles(current, target, t) {
    return {
        base: lerpAngle(current.base, target.base, t),
        shoulder: lerpAngle(current.shoulder, target.shoulder, t),
        elbow: lerpAngle(current.elbow, target.elbow, t),
        wrist: lerpAngle(current.wrist, target.wrist, t)
    };
}

function getCurrentJointAngles() {
    return {
        base: THREE.MathUtils.radToDeg(robotArm.base.rotation.y),
        shoulder: THREE.MathUtils.radToDeg(robotArm.shoulder.rotation.x),
        elbow: THREE.MathUtils.radToDeg(robotArm.elbow.rotation.x),
        wrist: THREE.MathUtils.radToDeg(robotArm.wrist.rotation.x)
    };
}

function animate() {
    animationId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
}

function checkCollisionInTrajectory() {
    let collisions = 0;
    for (const point of trajectoryPoints) {
        if (point.collision) {
            collisions++;
        }
    }
    return collisions;
}

function updateCollisionStatus() {
    collisionCount = checkCollisionInTrajectory();
    hasCollisionDetected = collisionCount > 0;
    
    document.getElementById('collision-count').textContent = collisionCount;
    
    const statusEl = document.getElementById('collision-status');
    if (hasCollisionDetected) {
        statusEl.textContent = `碰撞警告: ${collisionCount}点`;
        statusEl.className = 'status danger';
    } else {
        statusEl.textContent = '无碰撞';
        statusEl.className = 'status safe';
    }
}

function triggerCollisionWarning() {
    if (!collisionWarningEnabled) return;
    
    isAnimating = false;
    
    if (stoneGroup.rough) {
        stoneGroup.rough.material.color.setHex(0xff0000);
        stoneGroup.rough.material.size = 0.15;
    }
    if (stoneGroup.safe) {
        stoneGroup.safe.material.color.setHex(0xff4444);
    }
    
    const container = document.getElementById('canvas-container');
    let overlay = document.querySelector('.stone-warning-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'stone-warning-overlay';
        container.appendChild(overlay);
    }
    
    showCollisionModal();
    
    log(`警告！检测到 ${collisionCount} 个碰撞点，仿真已停止`, 'error');
}

function showCollisionModal() {
    const container = document.getElementById('canvas-container');
    
    let modal = document.querySelector('.collision-modal');
    if (modal) {
        modal.remove();
    }
    
    modal = document.createElement('div');
    modal.className = 'collision-modal';
    modal.innerHTML = `
        <h3>⚠️ 碰撞警告</h3>
        <p>检测到轨迹有 ${collisionCount} 个点可能切入玉肉层</p>
        <p>玉石已变红警示，请调整轨迹参数后重试</p>
        <button onclick="dismissCollisionWarning()">确认</button>
    `;
    container.appendChild(modal);
}

function dismissCollisionWarning() {
    const modal = document.querySelector('.collision-modal');
    if (modal) {
        modal.remove();
    }
    
    const overlay = document.querySelector('.stone-warning-overlay');
    if (overlay) {
        overlay.remove();
    }
    
    resetStoneColors();
    
    log('警告已确认，请修改轨迹参数', 'warning');
}

function resetStoneColors() {
    if (stoneGroup.rough) {
        stoneGroup.rough.material.color.setHex(0x886644);
        stoneGroup.rough.material.size = 0.08;
    }
    if (stoneGroup.safe) {
        stoneGroup.safe.material.color.setHex(0x00ff88);
    }
}

function startTrajectoryAnimation() {
    if (trajectoryPoints.length === 0) {
        log('没有可播放的轨迹数据', 'warning');
        return;
    }
    
    updateCollisionStatus();
    
    if (collisionWarningEnabled && hasCollisionDetected) {
        log(`警告：轨迹包含 ${collisionCount} 个碰撞点`, 'warning');
    }
    
    isAnimating = true;
    currentPointIndex = 0;
    log(`开始轨迹动画，共 ${trajectoryPoints.length} 个点`, 'success');
    
    animateToNextPoint();
}

function animateToNextPoint() {
    if (!isAnimating || currentPointIndex >= trajectoryPoints.length) {
        log('轨迹动画完成', 'success');
        isAnimating = false;
        return;
    }
    
    const targetPoint = trajectoryPoints[currentPointIndex];
    
    if (collisionWarningEnabled && targetPoint.collision) {
        log(`检测到碰撞点 (索引: ${currentPointIndex})，触发警告`, 'error');
        triggerCollisionWarning();
        return;
    }
    
    const targetAngles = calculateJointAngles(targetPoint);
    
    const currentAngles = getCurrentJointAngles();
    
    const duration = 300 / animationSpeed;
    const startTime = Date.now();
    
    function animateStep() {
        if (!isAnimating) return;
        
        const elapsed = Date.now() - startTime;
        const t = Math.min(elapsed / duration, 1);
        const easedT = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        
        const interpolatedAngles = lerpJointAngles(currentAngles, targetAngles, easedT);
        setRobotArmPose(interpolatedAngles);
        
        const toolPos = getToolTipWorldPosition();
        document.getElementById('current-point').textContent = 
            `当前位置: (${toolPos.x.toFixed(2)}, ${toolPos.y.toFixed(2)}, ${toolPos.z.toFixed(2)})`;
        
        if (t < 1) {
            requestAnimationFrame(animateStep);
        } else {
            setRobotArmPose(targetAngles);
            currentPointIndex++;
            
            if (currentPointIndex % 10 === 0) {
                log(`已完成 ${currentPointIndex}/${trajectoryPoints.length} 个点`, 'info');
            }
            
            document.getElementById('trajectory-info').textContent = 
                `轨迹点: ${currentPointIndex}/${trajectoryPoints.length}`;
            
            setTimeout(animateToNextPoint, 30 / animationSpeed);
        }
    }
    
    animateStep();
}

function connectToBridge() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        log('已经连接到 Bridge', 'warning');
        return;
    }
    
    try {
        ws = new WebSocket(BRIDGE_URL);
        
        ws.onopen = () => {
            document.getElementById('connection-status').textContent = '已连接';
            document.getElementById('connection-status').className = 'status connected';
            log('已连接到 arm-bridge 服务', 'success');
        };
        
        ws.onmessage = (event) => {
            try {
                const message = JSON.parse(event.data);
                handleBridgeMessage(message);
            } catch (e) {
                console.error('消息解析错误:', e);
            }
        };
        
        ws.onclose = () => {
            document.getElementById('connection-status').textContent = '未连接';
            document.getElementById('connection-status').className = 'status disconnected';
            log('与 arm-bridge 的连接已断开', 'warning');
        };
        
        ws.onerror = (error) => {
            log('WebSocket 连接错误', 'error');
            console.error(error);
        };
    } catch (e) {
        log('连接失败: ' + e.message, 'error');
    }
}

function disconnectFromBridge() {
    if (ws) {
        ws.close();
        ws = null;
    }
    log('已断开连接', 'info');
}

function handleBridgeMessage(message) {
    switch (message.type) {
        case 'connected':
            log('Bridge 欢迎消息: ' + message.data.message, 'info');
            break;
            
        case 'trajectory_data':
        case 'trajectory_update':
            if (message.data.trajectory) {
                trajectoryPoints = message.data.trajectory;
                updateTrajectoryLine();
                updateCollisionStatus();
                log(`收到轨迹数据，共 ${trajectoryPoints.length} 个点`, 'success');
                
                if (message.data.collision_count > 0) {
                    log(`警告: 检测到 ${message.data.collision_count} 个碰撞点`, 'warning');
                }
            } else if (Array.isArray(message.data)) {
                trajectoryPoints = message.data;
                updateTrajectoryLine();
                updateCollisionStatus();
                log(`收到轨迹数据，共 ${trajectoryPoints.length} 个点`, 'success');
            }
            break;
            
        default:
            console.log('未知消息类型:', message.type);
    }
}

async function fetchTrajectoryData() {
    try {
        const response = await fetch(`${BRIDGE_API}/trajectory`);
        const data = await response.json();
        
        if (data.status === 'success') {
            trajectoryPoints = data.trajectory;
            updateTrajectoryLine();
            updateCollisionStatus();
            document.getElementById('trajectory-info').textContent = 
                `轨迹点: 0/${trajectoryPoints.length}`;
            log(`获取到 ${trajectoryPoints.length} 个轨迹点`, 'success');
            
            if (data.collision_count > 0) {
                log(`警告: 检测到 ${data.collision_count} 个碰撞点`, 'warning');
            }
        }
    } catch (e) {
        log('获取轨迹数据失败: ' + e.message, 'error');
    }
}

function log(message, type = 'info') {
    const logContainer = document.getElementById('log-container');
    const logEntry = document.createElement('div');
    logEntry.className = `log-entry ${type}`;
    const timestamp = new Date().toLocaleTimeString();
    logEntry.textContent = `[${timestamp}] ${message}`;
    logContainer.appendChild(logEntry);
    logContainer.scrollTop = logContainer.scrollHeight;
}

function onWindowResize() {
    const container = document.getElementById('canvas-container');
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
}

document.addEventListener('DOMContentLoaded', () => {
    init();
    
    document.getElementById('btn-connect').addEventListener('click', connectToBridge);
    document.getElementById('btn-disconnect').addEventListener('click', disconnectFromBridge);
    
    document.getElementById('btn-start').addEventListener('click', () => {
        if (trajectoryPoints.length === 0) {
            fetchTrajectoryData().then(() => {
                startTrajectoryAnimation();
            });
        } else {
            startTrajectoryAnimation();
        }
    });
    
    document.getElementById('btn-pause').addEventListener('click', () => {
        isAnimating = false;
        log('动画已暂停', 'info');
    });
    
    document.getElementById('btn-reset').addEventListener('click', () => {
        isAnimating = false;
        currentPointIndex = 0;
        setRobotArmPose({ base: 0, shoulder: -45, elbow: 90, wrist: -45 });
        document.getElementById('trajectory-info').textContent = `轨迹点: 0/${trajectoryPoints.length}`;
        document.getElementById('current-point').textContent = '当前位置: (0, 0, 0)';
        log('已重置', 'info');
    });
    
    document.getElementById('show-rough').addEventListener('change', (e) => {
        if (stoneGroup.rough) stoneGroup.rough.visible = e.target.checked;
    });
    
    document.getElementById('show-safe').addEventListener('change', (e) => {
        if (stoneGroup.safe) stoneGroup.safe.visible = e.target.checked;
    });
    
    document.getElementById('show-trajectory').addEventListener('change', (e) => {
        if (trajectoryLine) trajectoryLine.visible = e.target.checked;
    });
    
    document.getElementById('show-tool-path').addEventListener('change', (e) => {
        if (toolPathLine) toolPathLine.visible = e.target.checked;
    });
    
    document.getElementById('speed-slider').addEventListener('input', (e) => {
        animationSpeed = parseFloat(e.target.value);
        document.getElementById('speed-value').textContent = animationSpeed.toFixed(1) + 'x';
    });
    
    document.getElementById('collision-warning').addEventListener('change', (e) => {
        collisionWarningEnabled = e.target.checked;
        if (collisionWarningEnabled) {
            log('原石表皮碰撞红线警告已开启', 'info');
            updateCollisionStatus();
        } else {
            log('原石表皮碰撞红线警告已关闭', 'warning');
        }
    });
    
    window.dismissCollisionWarning = dismissCollisionWarning;
    
    fetchTrajectoryData();
});
