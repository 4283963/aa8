import json
import math
import time
import random
from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

SAFE_MARGIN = 0.5
TOOL_RADIUS = 0.3
STEP_DISTANCE = 0.1

class StoneModel:
    def __init__(self):
        self.rough_surface = []
        self.safe_surface = []
        self.center = [0, 0, 0]

    def load_sample_rough_surface(self):
        points = []
        for theta in range(0, 360, 15):
            for phi in range(10, 170, 15):
                theta_rad = math.radians(theta)
                phi_rad = math.radians(phi)
                
                r_base = 2.5
                noise = 0.3 * math.sin(3 * theta_rad) * math.cos(2 * phi_rad)
                r = r_base + noise + random.uniform(-0.1, 0.1)
                
                x = r * math.sin(phi_rad) * math.cos(theta_rad)
                y = r * math.cos(phi_rad)
                z = r * math.sin(phi_rad) * math.sin(theta_rad)
                
                points.append({
                    'x': round(x, 4),
                    'y': round(y, 4),
                    'z': round(z, 4),
                    'roughness': round(abs(noise) + random.uniform(0, 0.2), 4)
                })
        self.rough_surface = points
        return points

    def load_sample_safe_surface(self):
        points = []
        for theta in range(0, 360, 15):
            for phi in range(15, 165, 15):
                theta_rad = math.radians(theta)
                phi_rad = math.radians(phi)
                
                r_base = 1.8
                noise = 0.1 * math.sin(2 * theta_rad) * math.cos(3 * phi_rad)
                r = r_base + noise
                
                x = r * math.sin(phi_rad) * math.cos(theta_rad)
                y = r * math.cos(phi_rad)
                z = r * math.sin(phi_rad) * math.sin(theta_rad)
                
                points.append({
                    'x': round(x, 4),
                    'y': round(y, 4),
                    'z': round(z, 4)
                })
        self.safe_surface = points
        return points

class TrajectoryCalculator:
    def __init__(self):
        self.stone = StoneModel()
        self.trajectory = []
        self.waypoints = []

    def calculate_trajectory(self):
        rough_points = self.stone.load_sample_rough_surface()
        safe_points = self.stone.load_sample_safe_surface()
        
        self.trajectory = []
        self.waypoints = []
        self.collision_count = 0
        
        sorted_rough = sorted(
            rough_points,
            key=lambda p: (math.atan2(p['z'], p['x']), p['y'])
        )
        
        prev_point = None
        for rough_pt in sorted_rough:
            target = self._calculate_safe_target(rough_pt, safe_points)
            
            if target is None:
                continue
            
            collision = self._check_collision(target, safe_points)
            if collision:
                self.collision_count += 1
            
            waypoint = {
                'x': target['x'],
                'y': target['y'],
                'z': target['z'],
                'nx': target.get('nx', 0),
                'ny': target.get('ny', 0),
                'nz': target.get('nz', 0),
                'roughness': rough_pt['roughness'],
                'depth': round(rough_pt['roughness'] * 0.5, 4),
                'tool_speed': max(0.5, min(2.0, 1.5 - rough_pt['roughness'])),
                'collision': collision
            }
            
            if prev_point is None or self._distance(prev_point, waypoint) >= STEP_DISTANCE:
                self.trajectory.append(waypoint)
                prev_point = waypoint
        
        self.waypoints = [
            {
                'index': i,
                'x': wp['x'],
                'y': wp['y'],
                'z': wp['z']
            }
            for i, wp in enumerate(self.trajectory)
        ]
        
        return self.trajectory
    
    def _check_collision(self, target_point, safe_points):
        target_vec = [target_point['x'], target_point['y'], target_point['z']]
        center = self.stone.center
        
        target_dist = math.sqrt(
            (target_vec[0] - center[0]) ** 2 +
            (target_vec[1] - center[1]) ** 2 +
            (target_vec[2] - center[2]) ** 2
        )
        
        min_safe_dist = float('inf')
        for safe_pt in safe_points:
            safe_vec = [safe_pt['x'], safe_pt['y'], safe_pt['z']]
            safe_dist = math.sqrt(
                (safe_vec[0] - center[0]) ** 2 +
                (safe_vec[1] - center[1]) ** 2 +
                (safe_vec[2] - center[2]) ** 2
            )
            if safe_dist < min_safe_dist:
                min_safe_dist = safe_dist
        
        threshold = min_safe_dist + TOOL_RADIUS * 0.3
        
        return target_dist < threshold

    def _calculate_safe_target(self, rough_point, safe_points):
        rough_vec = [rough_point['x'], rough_point['y'], rough_point['z']]
        center = self.stone.center
        
        direction = [
            rough_vec[0] - center[0],
            rough_vec[1] - center[1],
            rough_vec[2] - center[2]
        ]
        
        dist = math.sqrt(sum(d * d for d in direction))
        if dist == 0:
            return None
        
        direction = [d / dist for d in direction]
        
        closest_safe = None
        closest_dist = float('inf')
        
        for safe_pt in safe_points:
            safe_vec = [safe_pt['x'], safe_pt['y'], safe_pt['z']]
            d = math.sqrt(
                (rough_vec[0] - safe_vec[0]) ** 2 +
                (rough_vec[1] - safe_vec[1]) ** 2 +
                (rough_vec[2] - safe_vec[2]) ** 2
            )
            if d < closest_dist:
                closest_dist = d
                closest_safe = safe_vec
        
        if closest_safe is None:
            return None
        
        safe_to_rough = [
            rough_vec[0] - closest_safe[0],
            rough_vec[1] - closest_safe[1],
            rough_vec[2] - closest_safe[2]
        ]
        dist_safe_to_rough = math.sqrt(sum(d * d for d in safe_to_rough))
        
        if dist_safe_to_rough == 0:
            return None
        
        safe_to_rough = [d / dist_safe_to_rough for d in safe_to_rough]
        
        offset = SAFE_MARGIN + TOOL_RADIUS
        target_point = [
            closest_safe[i] + safe_to_rough[i] * offset
            for i in range(3)
        ]
        
        normal = [-d for d in safe_to_rough]
        
        return {
            'x': round(target_point[0], 4),
            'y': round(target_point[1], 4),
            'z': round(target_point[2], 4),
            'nx': round(normal[0], 4),
            'ny': round(normal[1], 4),
            'nz': round(normal[2], 4)
        }

    def _distance(self, p1, p2):
        return math.sqrt(
            (p1['x'] - p2['x']) ** 2 +
            (p1['y'] - p2['y']) ** 2 +
            (p1['z'] - p2['z']) ** 2
        )

    def get_arm_joint_angles(self, target_point):
        base_rotation = math.atan2(target_point['x'], target_point['z'])
        
        xz_dist = math.sqrt(target_point['x'] ** 2 + target_point['z'] ** 2)
        y_coord = target_point['y']
        
        arm_length = 1.5
        fore_arm_length = 1.2
        
        shoulder_angle = math.atan2(y_coord, xz_dist)
        
        distance = math.sqrt(xz_dist ** 2 + y_coord ** 2)
        try:
            cos_angle = (arm_length ** 2 + distance ** 2 - fore_arm_length ** 2) / \
                        (2 * arm_length * distance)
            cos_angle = max(-1, min(1, cos_angle))
            inner_angle = math.acos(cos_angle)
            shoulder_angle = shoulder_angle - inner_angle
        except:
            pass
        
        try:
            cos_elbow = (arm_length ** 2 + fore_arm_length ** 2 - distance ** 2) / \
                        (2 * arm_length * fore_arm_length)
            cos_elbow = max(-1, min(1, cos_elbow))
            elbow_angle = math.pi - math.acos(cos_elbow)
        except:
            elbow_angle = math.pi / 2
        
        wrist_angle = -shoulder_angle - elbow_angle
        
        return {
            'base': round(math.degrees(base_rotation), 2),
            'shoulder': round(math.degrees(shoulder_angle), 2),
            'elbow': round(math.degrees(elbow_angle), 2),
            'wrist': round(math.degrees(wrist_angle), 2)
        }

calculator = TrajectoryCalculator()

@app.route('/api/trajectory', methods=['GET'])
def get_trajectory():
    trajectory = calculator.calculate_trajectory()
    return jsonify({
        'status': 'success',
        'point_count': len(trajectory),
        'collision_count': getattr(calculator, 'collision_count', 0),
        'has_collision': getattr(calculator, 'collision_count', 0) > 0,
        'trajectory': trajectory
    })

@app.route('/api/trajectory/waypoints', methods=['GET'])
def get_waypoints():
    if not calculator.waypoints:
        calculator.calculate_trajectory()
    return jsonify({
        'status': 'success',
        'waypoint_count': len(calculator.waypoints),
        'waypoints': calculator.waypoints
    })

@app.route('/api/trajectory/point/<int:index>', methods=['GET'])
def get_trajectory_point(index):
    if not calculator.trajectory:
        calculator.calculate_trajectory()
    
    if 0 <= index < len(calculator.trajectory):
        point = calculator.trajectory[index]
        joint_angles = calculator.get_arm_joint_angles(point)
        return jsonify({
            'status': 'success',
            'point': point,
            'joint_angles': joint_angles
        })
    else:
        return jsonify({
            'status': 'error',
            'message': f'Index {index} out of range (0-{len(calculator.trajectory)-1})'
        }), 404

@app.route('/api/arm/forward', methods=['POST'])
def forward_kinematics():
    data = request.json
    joint_angles = data.get('joints', {})
    
    base = math.radians(joint_angles.get('base', 0))
    shoulder = math.radians(joint_angles.get('shoulder', -45))
    elbow = math.radians(joint_angles.get('elbow', 90))
    
    arm_length = 1.5
    fore_arm_length = 1.2
    
    shoulder_x = 0
    shoulder_y = 0.5
    shoulder_z = 0
    
    elbow_x = shoulder_x + arm_length * math.cos(shoulder) * math.cos(base)
    elbow_y = shoulder_y + arm_length * math.sin(shoulder)
    elbow_z = shoulder_z + arm_length * math.cos(shoulder) * math.sin(base)
    
    total_angle = shoulder + elbow
    tool_x = elbow_x + fore_arm_length * math.cos(total_angle) * math.cos(base)
    tool_y = elbow_y + fore_arm_length * math.sin(total_angle)
    tool_z = elbow_z + fore_arm_length * math.cos(total_angle) * math.sin(base)
    
    return jsonify({
        'status': 'success',
        'shoulder': {'x': shoulder_x, 'y': shoulder_y, 'z': shoulder_z},
        'elbow': {'x': elbow_x, 'y': elbow_y, 'z': elbow_z},
        'tool': {'x': tool_x, 'y': tool_y, 'z': tool_z}
    })

@app.route('/api/stone/surface', methods=['GET'])
def get_stone_surface():
    surface_type = request.args.get('type', 'rough')
    
    if surface_type == 'safe':
        points = calculator.stone.load_sample_safe_surface()
    else:
        points = calculator.stone.load_sample_rough_surface()
    
    return jsonify({
        'status': 'success',
        'type': surface_type,
        'point_count': len(points),
        'points': points
    })

@app.route('/api/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'healthy',
        'service': 'arm-calc',
        'timestamp': time.time()
    })

if __name__ == '__main__':
    print("=" * 60)
    print("ARM-CALC: 玉石去皮轨迹计算服务")
    print("=" * 60)
    print(f"安全余量: {SAFE_MARGIN}")
    print(f"磨头半径: {TOOL_RADIUS}")
    print(f"步距: {STEP_DISTANCE}")
    print("-" * 60)
    print("正在初始化轨迹计算器...")
    
    trajectory = calculator.calculate_trajectory()
    print(f"轨迹点数量: {len(trajectory)}")
    print(f"首个轨迹点: {trajectory[0] if trajectory else 'N/A'}")
    print("-" * 60)
    print("服务启动中...")
    
    app.run(host='0.0.0.0', port=5000, debug=False)
