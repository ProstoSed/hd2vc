import struct
import math

# Minimal stand-in for scipy.spatial.transform.Rotation — echoes the matrix rows verbatim so a
# parse->write round-trip reproduces the original rotation bytes EXACTLY (no float drift). We never
# modify rotations during migration, so no real rotation math is needed.
class Rotation:
    def __init__(self, rows):
        self._rows = [list(rows[0]), list(rows[1]), list(rows[2])]
    @classmethod
    def from_matrix(cls, m):
        return cls(m)
    def as_matrix(self):
        return self._rows
    def as_quat(self):
        return [0.0, 0.0, 0.0, 1.0]

VERSION = "2.0.10"
CURRENT_PARTICLE_EFFECT_VERSION = 0x73
VALID_PARTICLE_EFFECT_VERSIONS = [0x73, 0x72, 0x71, 0x6F, 0x6E, 0x6D]

def clear_layout(layout):
    if layout is not None:
        while layout.count():
            item = layout.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
            elif item.layout():
                clear_layout(item.layout())

class EmitterPosition:

    def __init__(self):
        self.fileOffset = 0
        self.position = [0, 0, 0]

    @classmethod
    def fromBytes(cls, data):
        g = EmitterPosition()
        g.position = list(struct.unpack("<fff", data[0:12]))
        return g
        
    def to_bytes(self):
        return struct.pack("<fff", *self.position)

    def setOffset(self, offset):
        self.fileOffset = offset

    def getOffset(self):
        return self.fileOffset

class EmitterRotation:

    def __init__(self):
        self.fileOffset = 0
        self.rotation = None

    @classmethod
    def fromBytes(cls, data):
        g = EmitterRotation()
        g.rotation = Rotation.from_matrix([
            list(struct.unpack("<fff", data[0:12])),
            list(struct.unpack("<fff", data[16:28])),
            list(struct.unpack("<fff", data[32:44]))
        ])
        return g
        
    def to_bytes(self):
        rot_mat = self.rotation.as_matrix()
        row1 = struct.pack("<fff", *rot_mat[0])
        row2 = struct.pack("<fff", *rot_mat[1])
        row3 = struct.pack("<fff", *rot_mat[2])
        zero_as_bytes = bytearray(4)
        return row1 + zero_as_bytes + row2 + zero_as_bytes + row3 + zero_as_bytes

    def getRotationMatrix(self):
        return self.rotation.as_matrix()

    def getQuaternion(self):
        return self.rotation.as_quat()

    def setOffset(self, offset):
        self.fileOffset = offset

    def getOffset(self):
        return self.fileOffset

class VisualizerComponent:
    
    def __init__(self):
        self.component_type = 0
        self.component_format = 0
        
    def from_memory_stream(self, stream):
        self.component_type = stream.uint32_read()
        self.component_format = stream.uint32_read()
        stream.advance(12)
    
    def write_to_memory_stream(self, stream):
        stream.write(struct.pack("<II", self.component_type, self.component_format))
        stream.advance(12)

class Visualizer:
    
    BILLBOARD = 0
    LIGHT = 1
    MESH = 2
    UNKNOWN3 = 3
    UNKNOWN4 = 4
    
    def __init__(self):
        self.components = []
        self.num_components = 0
    
    def from_memory_stream(self, stream):
        self.visualizer_type = stream.uint32_read()
        self.start = stream.tell()
        self.end = stream.tell()
        if self.visualizer_type == Visualizer.BILLBOARD:
            self.unk1 = stream.uint32_read()
            self.unk2 = stream.uint32_read()
            self.material_id = stream.uint64_read()
            self.start = stream.tell()
            self.data = stream.read(240)
            self.end = stream.tell()
        elif self.visualizer_type == Visualizer.LIGHT:
            self.data = stream.read(256)
            self.end = stream.tell()
        elif self.visualizer_type == Visualizer.MESH:
            self.unit_id = stream.uint64_read()
            self.mesh_id = stream.uint64_read()
            self.material_id = stream.uint64_read()
            self.start = stream.tell()
            self.data = stream.read(224)
            self.end = stream.tell()
        elif self.visualizer_type == Visualizer.UNKNOWN3:
            self.unk1 = stream.uint32_read()
            self.unk2 = stream.uint32_read()
            self.material_id = stream.uint64_read()
            self.start = stream.tell()
            self.data = stream.read(232)
            self.end = stream.tell()
        elif self.visualizer_type == Visualizer.UNKNOWN4:
            self.material_id = stream.uint64_read()
            self.unk1 = stream.uint32_read()
            self.start = stream.tell()
            self.data = stream.read(244)
            self.end = stream.tell()
        stream.seek(self.start)
        self.num_components = stream.uint32_read()
        self.components = []
        for _ in range(self.num_components):
            c = VisualizerComponent()
            c.from_memory_stream(stream)
            self.components.append(c)
        stream.seek(self.end)
            
    def write_to_memory_stream(self, stream):
        if self.visualizer_type == Visualizer.BILLBOARD:
            data = struct.pack("<IIIQ", self.visualizer_type, self.unk1, self.unk2, self.material_id)
            stream.write(data)
        elif self.visualizer_type == Visualizer.LIGHT:
            data = struct.pack("<I", self.visualizer_type)
            stream.write(data)
        elif self.visualizer_type == Visualizer.MESH:
            data = struct.pack("<IQQQ", self.visualizer_type, self.unit_id, self.mesh_id, self.material_id)
            stream.write(data)
        elif self.visualizer_type == Visualizer.UNKNOWN3:
            data = struct.pack("<IIIQ", self.visualizer_type, self.unk1, self.unk2, self.material_id)
            stream.write(data)
        elif self.visualizer_type == Visualizer.UNKNOWN4:
            data = struct.pack("<IQI", self.visualizer_type, self.material_id, self.unk1)
            stream.write(data)
        start = stream.tell()
        stream.write(self.data)
        end = stream.tell()
        stream.seek(start+4)
        for component in self.components:
            component.write_to_memory_stream(stream)
        stream.seek(end)
        
class Graph:
    def __init__(self, layers = 1):
        self.num_layers = layers
        self.extra_layers = []
        
    def from_memory_stream(self, stream):
        self.x = [stream.float32_read() for _ in range(10)]
        self.y = [stream.float32_read() for _ in range(10)]
        for _ in range(self.num_layers - 1):
            layer_x = [stream.float32_read() for _ in range(10)]
            layer_y = [stream.float32_read() for _ in range(10)]
            self.extra_layers.append((layer_x, layer_y))
        
        
    def write_to_memory_stream(self, stream):
        stream.write(struct.pack("<ffffffffff", *self.x))
        stream.write(struct.pack("<ffffffffff", *self.y))
        for i in range(self.num_layers - 1):
            layer = self.extra_layers[i]
            stream.write(struct.pack("<ffffffffff", *layer[0]))
            stream.write(struct.pack("<ffffffffff", *layer[1]))
        
class ColorGraph:
    def __init__(self):
        pass
        
    def from_memory_stream(self, stream):
        self.x = [stream.float32_read() for _ in range(10)]
        self.y = [[stream.float32_read() for _ in range(3)] for _ in range(10)]
        
    def write_to_memory_stream(self, stream):
        stream.write(struct.pack("<ffffffffff", *self.x))
        for color in self.y:
            stream.write(struct.pack("<fff", *color))
            
class BurstEmitterGraph:
    
    def __init__(self):
        self.times = []
        self.num_particles = []
        
    def from_memory_stream(self, stream):
        for _ in range(10):
            self.times.append(stream.float32_read())
            self.num_particles.append((stream.uint32_read(), stream.uint32_read()))
        
    def write_to_memory_stream(self, stream):
        for i in range(10):
            stream.write(struct.pack("<fII", self.times[i], self.num_particles[i][0], self.num_particles[i][1]))

class Emitter:
    
    BURST = 0x0C
    RATE = 0x0B
    
    def __init__(self):
        pass
        
    def from_memory_stream(self, stream):
        self.emitter_type = stream.uint32_read()
        if self.emitter_type == Emitter.BURST:
            burst_graph = BurstEmitterGraph()
            burst_graph.from_memory_stream(stream)
            self.burst_graph = burst_graph
        elif self.emitter_type == Emitter.RATE:
            self.initial_rate_min = stream.float32_read()
            self.initial_rate_max = stream.float32_read()
            rate_graph = Graph()
            rate_graph.from_memory_stream(stream)
            self.rate_graph = rate_graph
            
    def write_to_memory_stream(self, stream):
        stream.advance(4)
        if self.emitter_type == Emitter.BURST:
            self.burst_graph.write_to_memory_stream(stream)
        elif self.emitter_type == Emitter.RATE:
            stream.write(struct.pack("<ff", self.initial_rate_min, self.initial_rate_max))
            self.rate_graph.write_to_memory_stream(stream)
        

class ParticleSystem:
    def __init__(self, version):
        self.version = version
        self.scale_graphs = []
        self.opacity_graphs = []
        self.color_graphs = []
        self.color_graph_offsets = []
        self.other_graph_offsets = []
        self.other_graphs = []
        self.emitter_offsets = []
        self.emitters = []
        self.visualizer = None
        self.offset = 0
        self.max_num_particles = 0
        self.component_chunk = bytearray()
        self.emitter_chunk = bytearray()
        
    def is_rendering(self):
        return self.non_rendering == 0
        
    def from_memory_stream(self, stream):
        self.scale_graphs.clear()
        self.opacity_graphs.clear()
        self.color_graphs.clear()
        self.color_graph_offsets.clear()
        self.other_graphs.clear()
        self.other_graph_offsets.clear()
        self.emitters.clear()
        self.offset = stream.tell()
        self.max_num_particles = stream.uint32_read()
        self.num_components = stream.uint32_read()
        self.unk1 = stream.read(68)
        #self.advance(4)
        #self.advance(64)
        self.non_rendering = stream.uint32_read()
        self.unk2 = stream.read(40)
        # rotation
        self.rotation = EmitterRotation.fromBytes(stream.read(48))
        # position
        self.position = EmitterPosition.fromBytes(stream.read(12))
        self.unk3 = stream.read(52)
        self.component_list_offset = stream.uint32_read()
        self.unk4 = stream.read(4)
        self.emitter_offset = stream.uint32_read()
        self.unk5 = stream.read(8)
        self.visualizer_offset = stream.uint32_read()
        self.size = stream.uint32_read()
        stream.seek(self.offset + self.component_list_offset)
        self.component_chunk = stream.read(self.emitter_offset - self.component_list_offset)
        stream.seek(self.offset + self.emitter_offset)
        self.emitter_chunk = stream.read(self.visualizer_offset-self.emitter_offset)
        if not self.is_rendering():
            stream.seek(self.offset + self.size)
            return
        if self.visualizer_offset == self.size:
            stream.seek(self.offset + self.size)
            return
        '''    
        # get emitters
        stream.seek(self.offset + self.emitter_offset)
        #emitter_type = stream.uint32_read()
        
        stop = False
        while not stop:
            emitter_type = stream.uint32_read()
            while emitter_type not in [Emitter.BURST, Emitter.RATE]:
                emitter_type = stream.uint32_read()
                if stream.tell() >= self.offset + self.visualizer_offset:
                    stop = True
                    break
            if not stop:
                stream.advance(-4)
                offset = stream.tell()
                emitter = Emitter()
                emitter.from_memory_stream(stream)
                if stream.tell() >= self.offset + self.visualizer_offset:
                    break
                self.emitters.append(emitter)
                self.emitter_offsets.append(offset)
        '''
            
        # get visualizer
        stream.seek(self.offset + self.visualizer_offset)
        visualizer = Visualizer()
        visualizer.from_memory_stream(stream)
        self.visualizer = visualizer
        
        # get graphs/components
        while stream.tell() < self.offset + self.size:
            # get component type
            component_type = stream.uint32_read()
            subtype = 0
            if component_type in [0x05, 0x04, 0x0F]: # graph, maybe. check subtype
                subtype = stream.uint32_read()
                if subtype < 0x20:
                    stream.advance(-4)
                    continue
                else:
                    stream.advance(-8)
            elif component_type == 0x00: # skip
                continue
            elif component_type == 0x11: # don't like this, but there doesn't seem to be a good way to handle this
                if stream.tell() + 284 < self.offset + self.size:
                    stream.advance(284)
            elif component_type == 0x0B:
                stream.advance(24)
                continue
            else: # skip
                continue
            if stream.tell() + 16 > self.offset + self.size:
                break
            component_type = [stream.uint32_read() for _ in range(4)]
            if component_type[0] == 0x04 and component_type[1] >= 0x20: # graph
                stream.advance(4)
                self.other_graph_offsets.append(stream.tell() - self.offset)
                unk_graph = Graph(2)
                unk_graph.from_memory_stream(stream)
                self.other_graphs.append(unk_graph)
                stream.advance(8) # unknown data
            elif component_type[0] == 0x05 and component_type[1] >= 0x20: # color graph
                # color graph
                stream.advance(-4)
                self.color_graph_offsets.append(stream.tell() - self.offset)
                scale = Graph(2)
                scale.from_memory_stream(stream)
                self.scale_graphs.append(scale)
                opacity = Graph(2)
                opacity.from_memory_stream(stream)
                self.opacity_graphs.append(opacity)
                color = ColorGraph()
                color.from_memory_stream(stream)
                self.color_graphs.append(color)
                stream.advance(16) # unknown data
            elif component_type[1] == 0x05 and component_type[2] >= 0x20: # color graph
                self.color_graph_offsets.append(stream.tell() - self.offset)
                scale = Graph(2)
                scale.from_memory_stream(stream)
                self.scale_graphs.append(scale)
                opacity = Graph(2)
                opacity.from_memory_stream(stream)
                self.opacity_graphs.append(opacity)
                color = ColorGraph()
                color.from_memory_stream(stream)
                self.color_graphs.append(color)  
                stream.advance(16)
            elif component_type[0] == 0x0F and component_type[1] >= 0x20: # color graph, no scale
                stream.advance(-4)
                self.color_graph_offsets.append(stream.tell() - self.offset)
                scale = None
                self.scale_graphs.append(scale)
                opacity = Graph(2)
                opacity.from_memory_stream(stream)
                self.opacity_graphs.append(opacity)
                color = ColorGraph()
                color.from_memory_stream(stream)
                self.color_graphs.append(color)
                stream.advance(16)
            elif component_type[0] == 0x0B: # some float data
                stream.advance(12)
            else:
                continue
            
        stream.seek(self.offset + self.size)
        
    def write_to_memory_stream(self, stream):
        stream.write(struct.pack("<II", self.max_num_particles, self.num_components))
        stream.write(self.unk1)
        stream.write(struct.pack("<I", self.non_rendering))
        stream.write(self.unk2)
        stream.write(self.rotation.to_bytes())
        stream.write(self.position.to_bytes())
        stream.write(self.unk3)
        stream.write(struct.pack("<I", self.component_list_offset))
        stream.write(self.unk4)
        stream.write(struct.pack("<I", self.emitter_offset))
        stream.write(self.unk5)
        stream.write(struct.pack("<II", self.visualizer_offset, self.size))
        
        stream.seek(self.offset + self.component_list_offset)
        stream.write(self.component_chunk)
        stream.seek(self.offset + self.emitter_offset)
        stream.write(self.emitter_chunk)
        
        if self.non_rendering != 0:
            stream.seek(self.offset + self.size)
            return
        if self.visualizer_offset == self.size:
            stream.seek(self.offset + self.size)
            return
            
        for index, offset in enumerate(self.emitter_offsets):
            stream.seek(offset)
            self.emitters[index].write_to_memory_stream(stream)
            
        stream.seek(self.offset + self.visualizer_offset)
        self.visualizer.write_to_memory_stream(stream)
        for index, offset in enumerate(self.color_graph_offsets):
            stream.seek(offset + self.offset)
            if self.scale_graphs[index] is not None:
                self.scale_graphs[index].write_to_memory_stream(stream)
            self.opacity_graphs[index].write_to_memory_stream(stream)
            self.color_graphs[index].write_to_memory_stream(stream)
        for index, offset in enumerate(self.other_graph_offsets):
            stream.seek(offset + self.offset)
            self.other_graphs[index].write_to_memory_stream(stream)
        
        
class ParticleEffectVariable:
    def __init__(self):
        self.name_hash = 0
        self.x = 0
        self.y = 0
        self.z = 0
        
class ParticleParseException(Exception):
    pass

class ParticleEffect:
    def __init__(self):
        self.variables = []
        self.particle_systems = []
        self.min_lifetime = 0
        self.max_lifetime = 0
        self.num_variables = 0
        self.num_particle_systems = 0
        self.version = 0
        
    def from_memory_stream(self, stream):
        self.variables.clear()
        self.particle_systems.clear()
        self.version = stream.uint32_read()
        if self.version not in VALID_PARTICLE_EFFECT_VERSIONS:
            raise ParticleParseException()
        self.min_lifetime = stream.float32_read()
        self.max_lifetime = stream.float32_read()
        stream.advance(8)
        self.num_variables = stream.uint32_read()
        self.num_particle_systems = stream.uint32_read()
        stream.advance(44)
        if self.version in [0x6F, 0x71, 0x72, 0x73]:
            stream.advance(8)
        for _ in range(self.num_variables):
            new_var = ParticleEffectVariable()
            new_var.name_hash = stream.uint32_read()
            self.variables.append(new_var)
        for variable in self.variables:
            variable.x = stream.float32_read()
            variable.y = stream.float32_read()
            variable.z = stream.float32_read()
        for _ in range(self.num_particle_systems):
            new_system = ParticleSystem(self.version)
            new_system.from_memory_stream(stream)
            self.particle_systems.append(new_system)
            
    def write_to_memory_stream(self, stream):
        stream.seek(0)
        stream.write(struct.pack("<I", CURRENT_PARTICLE_EFFECT_VERSION))
        stream.write(struct.pack("<ff", self.min_lifetime, self.max_lifetime))
        stream.advance(8)
        stream.write(self.num_variables.to_bytes(4, byteorder="little"))
        stream.write(self.num_particle_systems.to_bytes(4, byteorder="little"))
        if self.version in [0x6F, 0x71, 0x72, 0x73]:
            stream.advance(52)
        else: # insert 8 bytes to match version 0x6F
            stream.advance(44)
            stream.data[stream.tell():stream.tell()] = bytearray(8)
            stream.advance(8)
            for particle_system in self.particle_systems:
                particle_system.offset += 8
        for variable in self.variables:
            stream.write(struct.pack("<I", variable.name_hash))
        for variable in self.variables:
            stream.write(struct.pack("<fff", variable.x, variable.y, variable.z))
        if self.version < 0x73:
            for particle_system in self.particle_systems:
                if particle_system.visualizer == None:
                    continue
                for v_component in particle_system.visualizer.components:
                    if v_component.component_format > 16:
                        v_component.component_format += 4
        for particle_system in self.particle_systems:
            stream.seek(particle_system.offset)
            particle_system.write_to_memory_stream(stream)
        if self.version < 0x71 and len(self.particle_systems) > 0:
            updated_offset = 0
            for particle_system in self.particle_systems:
                if particle_system.is_rendering():
                    offset = particle_system.offset + updated_offset + particle_system.emitter_offset - 16
                    stream.seek(offset)
                    value = stream.uint32_read()
                    stream.seek(stream.tell()+12)
                    if value == 8: # option 1. Insert 0x38 at the start. Find where 08 00 00 00 00 00 00 00 20 00 00 00 00 is and insert 0x30, 0x34, 0x38
                        stream.seek(particle_system.offset + updated_offset + 0xFC)
                        stream.write(struct.pack("<II", particle_system.visualizer_offset+16, particle_system.size+16))
                        stream.seek(particle_system.offset + updated_offset + particle_system.emitter_offset + 8)
                        stream.data[stream.tell():stream.tell()] = b'\xFF\xFF\xFF\xFF'
                        
                        replace_offset = stream.data.find(b'\x08\x00\x00\x00\x00\x00\x00\x00', particle_system.offset + particle_system.emitter_offset + updated_offset, particle_system.offset + particle_system.visualizer_offset + updated_offset)
                        if replace_offset == -1:
                            print("Error updating particle effect")
                            return 1
                        stream.seek(replace_offset + 8)
                        replace_value = stream.uint32_read()
                        stream.data[replace_offset+8:replace_offset+8] = struct.pack("<III", replace_value+0x10, replace_value+0x14, replace_value+0x18)
                        updated_offset += 16
                    else: # option 2: insert 0xFFFFFFFF at the start.
                        stream.seek(particle_system.offset + updated_offset + 0xFC)
                        stream.write(struct.pack("<II", particle_system.visualizer_offset+4, particle_system.size+4))
                        stream.seek(particle_system.offset + updated_offset + particle_system.emitter_offset + 8)
                        stream.data[stream.tell():stream.tell()] = b'\xFF\xFF\xFF\xFF'
                        updated_offset += 4
        if self.version != CURRENT_PARTICLE_EFFECT_VERSION:
            stream.seek(0)
            self.from_memory_stream(stream)
            self.version = CURRENT_PARTICLE_EFFECT_VERSION

class MemoryStream:
    '''
    Modified from https://github.com/kboykboy2/io_scene_helldivers2 with permission from kboykboy
    '''
    def __init__(self, Data=b"", io_mode = "read"):
        self.location = 0
        self.data = bytearray(Data)
        self.io_mode = io_mode
        self.endian = "<"

    def open(self, Data, io_mode = "read"): # Open Stream
        self.data = bytearray(Data)
        self.io_mode = io_mode

    def set_read_mode(self):
        self.io_mode = "read"

    def set_write_mode(self):
        self.io_mode = "write"

    def is_reading(self):
        return self.io_mode == "read"

    def is_writing(self):
        return self.io_mode == "write"

    def seek(self, location): # Go To Position In Stream
        self.location = location
        if self.location > len(self.data):
            missing_bytes = self.location - len(self.data)
            self.data += bytearray(missing_bytes)

    def tell(self): # Get Position In Stream
        return self.location
        
    def insert(self, length):
        self.data[self.location:self.location] = bytearray(length)
        
    def delete(self, length):
        self.data[self.location:self.location+length] = b''

    def read(self, length=-1): # read Bytes From Stream
        if length == -1:
            length = len(self.data) - self.location
        if self.location + length > len(self.data):
            raise Exception("reading past end of stream")

        newData = self.data[self.location:self.location+length]
        self.location += length
        return bytearray(newData)

    def advance(self, offset):
        self.location += offset
        if self.location < 0:
            self.location = 0
        if self.location > len(self.data):
            missing_bytes = self.location - len(self.data)
            self.data += bytearray(missing_bytes)

    def write(self, bytes): # Write Bytes To Stream
        length = len(bytes)
        if self.location + length > len(self.data):
            missing_bytes = (self.location + length) - len(self.data)
            self.data += bytearray(missing_bytes)
        self.data[self.location:self.location+length] = bytearray(bytes)
        self.location += length

    def read_format(self, format, size):
        format = self.endian+format
        return struct.unpack(format, self.read(size))[0]

    def bytes(self, value, size = -1):
        if size == -1:
            size = len(value)
        if len(value) != size:
            value = bytearray(size)

        if self.is_reading():
            return bytearray(self.read(size))
        elif self.is_writing():
            self.write(value)
            return bytearray(value)
        return value

    def int8_read(self):
        return self.read_format('b', 1)

    def uint8_read(self):
        return self.read_format('B', 1)

    def int16_read(self):
        return self.read_format('h', 2)

    def uint16_read(self):
        return self.read_format('H', 2)

    def int32_read(self):
        return self.read_format('i', 4)

    def uint32_read(self):
        return self.read_format('I', 4)

    def int64_read(self):
        return self.read_format('q', 8)

    def uint64_read(self):
        return self.read_format('Q', 8)
        
    def float32_read(self):
        return self.read_format('f', 4)

