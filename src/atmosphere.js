import {Color,Mesh,ShaderMaterial,SphereGeometry,BackSide,AdditiveBlending} from 'three';

export function createAtmosphere(radius,color,density=.55,dawn=false) {
  return new Mesh(new SphereGeometry(radius*(dawn?1.023:1.035),dawn?96:48,dawn?64:32),new ShaderMaterial({
    uniforms:{tint:{value:new Color(color)},density:{value:density},dawn:{value:dawn}},
    vertexShader:`
      varying vec3 worldPosition;
      varying vec3 worldNormal;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.0);
        worldPosition=world.xyz;
        worldNormal=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`
      uniform vec3 tint;
      uniform float density;
      uniform bool dawn;
      varying vec3 worldPosition;
      varying vec3 worldNormal;
      void main(){
        vec3 normal=normalize(worldNormal);
        vec3 viewDirection=normalize(cameraPosition-worldPosition);
        float edge=1.0-abs(dot(normal,viewDirection));
        float solarFacing=dot(normal,normalize(-worldPosition));
        float rim=pow(edge,3.5);
        float daylight=smoothstep(-0.18,0.45,solarFacing);
        gl_FragColor=vec4(tint,rim*density*(0.08+daylight*0.92));
        if(dawn){
          float sunrise=smoothstep(0.08,0.82,solarFacing);
          gl_FragColor=vec4(tint,pow(edge,29.0)*pow(sunrise,2.0)*density);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side:BackSide,transparent:true,depthWrite:false,blending:AdditiveBlending,
  }));
}
