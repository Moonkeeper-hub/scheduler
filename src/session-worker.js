import {planSession} from './session-planner.js';
self.onmessage=e=>{try{self.postMessage({result:planSession(e.data.project,e.data.settings,progress=>self.postMessage({progress}))})}catch(error){self.postMessage({error:error.message})}};
