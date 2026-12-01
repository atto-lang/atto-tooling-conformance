use std::io::{self, Read};

pub fn bytes(reader: impl Read, limit: usize) -> io::Result<Vec<u8>> {
    let mut buffer = Vec::new();
    reader.take(limit as u64 + 1).read_to_end(&mut buffer)?;
    if buffer.len() > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("input exceeds {limit} bytes"),
        ));
    }
    Ok(buffer)
}

pub fn text(reader: impl Read, limit: usize) -> io::Result<String> {
    String::from_utf8(bytes(reader, limit)?)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))
}
